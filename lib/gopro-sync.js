import { execFileSync } from 'node:child_process';
import { FFMPEG_BIN, FFPROBE_BIN } from './runtime-paths.js';

/**
 * Inspect GoPro MP4 metadata via ffprobe and extract the embedded `gpmd` (GPMF)
 * telemetry stream to read Hero 12/13 `GPS9` (or legacy `GPSU`) exact UTC start time.
 *
 * Returns video dimensions, fps, duration, and exact videoStartUtcSec for automatic
 * millisecond-accurate synchronization with Dragy VBO telemetry!
 */
export function probeGoProVideo(mp4Path) {
  const probeRaw = execFileSync(
    FFPROBE_BIN,
    ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', mp4Path],
    { encoding: 'utf8', maxBuffer: 10 * 1024 * 1024, timeout: 15000, windowsHide: true }
  );
  const probe = JSON.parse(probeRaw);
  const streams = Array.isArray(probe?.streams) ? probe.streams : [];
  const videoStream = streams.find((s) => s.codec_type === 'video');
  if (!videoStream) {
    throw new Error(`No video stream found in ${mp4Path}`);
  }
  const audioStreams = streams.filter((s) => s.codec_type === 'audio');
  const audioStream = audioStreams[0] || null;
  const gpmdStream = streams.find(
    (s) => s.codec_type === 'data' && s.codec_tag_string === 'gpmd'
  );

  // Prefer avg_frame_rate over r_frame_rate to avoid VFR timebases (600/1 or 90000/1) exploding totalFrames
  const parseRate = (rateStr) => {
    if (!rateStr || rateStr === '0/0') return null;
    const [num, den] = String(rateStr).split('/').map(Number);
    if (!Number.isFinite(num) || !Number.isFinite(den) || num <= 0 || den <= 0) return null;
    const val = num / den;
    if (val < 1 || val > 240) return null;
    return { val, frac: `${Math.round(num)}/${Math.round(den)}` };
  };
  const parsedRate = parseRate(videoStream.avg_frame_rate) || parseRate(videoStream.r_frame_rate);
  const fps = parsedRate ? parsedRate.val : 60000 / 1001;
  const fpsFraction = parsedRate ? parsedRate.frac : '60000/1001';

  let videoStartUtcSec = null;
  let syncMethod = 'manual';
  let gpsFixQuality = null;

  if (gpmdStream) {
    try {
      // Extract only the first 4 seconds of the gpmd binary stream (instant, <50ms!)
      const gpmdBuf = execFileSync(
        FFMPEG_BIN,
        ['-v', 'quiet', '-t', '4', '-i', mp4Path, '-map', `0:${gpmdStream.index}`, '-f', 'rawvideo', 'pipe:1'],
        { maxBuffer: 5 * 1024 * 1024, timeout: 15000, windowsHide: true }
      );

      // 1. Try GoPro Hero 11/12/13 GPS9 format
      const gps9Pos = gpmdBuf.indexOf('GPS9');
      if (gps9Pos !== -1 && gps9Pos + 8 <= gpmdBuf.length) {
        const gRep = gpmdBuf.readUInt16BE(gps9Pos + 6);
        if (gRep >= 1 && gps9Pos + 40 <= gpmdBuf.length) {
          const scalPos = gpmdBuf.lastIndexOf('SCAL', gps9Pos);
          let scals = [1e7, 1e7, 1000, 1000, 100, 1, 1000, 100, 1];
          if (scalPos !== -1 && gps9Pos - scalPos < 250) {
            const srep = gpmdBuf.readUInt16BE(scalPos + 6);
            if (srep === 9 && scalPos + 8 + 36 <= gpmdBuf.length) {
              const parsed = [];
              for (let k = 0; k < 9; k++) {
                parsed.push(gpmdBuf.readInt32BE(scalPos + 8 + k * 4));
              }
              if (parsed[6] > 0 && parsed[8] > 0) scals = parsed;
            }
          }
          const rawSecs = gpmdBuf.readInt32BE(gps9Pos + 8 + 6 * 4);
          const rawFix = gpmdBuf.readUInt16BE(gps9Pos + 8 + 7 * 4 + 2);
          const secsUtc = scals[6] > 0 ? rawSecs / scals[6] : NaN;
          const fixQuality = scals[8] > 0 ? rawFix / scals[8] : null;
          // Require a real GPS fix (2D/3D) or non-zero UTC timestamp so unfixed GPS9 doesn't lock to 00:00:00
          const hasValidLock = (fixQuality !== null && fixQuality >= 2) || secsUtc > 0;
          if (Number.isFinite(secsUtc) && secsUtc >= 0 && secsUtc < 86400 && hasValidLock) {
            videoStartUtcSec = secsUtc;
            syncMethod = 'gopro-gps9';
            gpsFixQuality = fixQuality;
          }
        }
      }

      // 2. Fallback: legacy GoPro GPSU string (YYMMDDHHMMSS.mmm)
      if (videoStartUtcSec === null) {
        const gpsuPos = gpmdBuf.indexOf('GPSU');
        if (gpsuPos !== -1 && gpsuPos + 24 <= gpmdBuf.length) {
          const s = gpmdBuf.subarray(gpsuPos + 8, gpsuPos + 24).toString('ascii');
          const m = s.match(/^\d{6}(\d{2})(\d{2})(\d{2}\.\d{3})/);
          if (m) {
            videoStartUtcSec = parseInt(m[1], 10) * 3600 + parseInt(m[2], 10) * 60 + parseFloat(m[3]);
            syncMethod = 'gopro-gpsu';
          }
        }
      }
    } catch {
      // Non-fatal: fallback to creation_time or manual sync
    }
  }

  const creationTime = videoStream.tags?.creation_time ?? probe.format?.tags?.creation_time ?? null;

  // 3. Fallback for non-GoPro cameras (DJI Osmo Action, Insta360, iPhone, Dashcams):
  //    extract coarse UTC time-of-day from MP4 container `creation_time` so users only need minor offset tuning!
  if (videoStartUtcSec === null && creationTime) {
    const dt = new Date(creationTime);
    if (!Number.isNaN(dt.getTime())) {
      videoStartUtcSec =
        dt.getUTCHours() * 3600 +
        dt.getUTCMinutes() * 60 +
        dt.getUTCSeconds() +
        dt.getUTCMilliseconds() / 1000;
      syncMethod = 'creation-time';
    }
  }

  // Respect display matrix / tags rotation so portrait videos are not stretched on export
  const sideRotation = Array.isArray(videoStream.side_data_list)
    ? videoStream.side_data_list.find((d) => Number.isFinite(Number(d?.rotation)))?.rotation
    : null;
  const rotation = Number(sideRotation ?? videoStream.tags?.rotate ?? 0) || 0;
  const isRotated90 = Math.abs(Math.round(rotation)) % 180 === 90;
  const rawW = Number(videoStream.width) || 1920;
  const rawH = Number(videoStream.height) || 1080;

  // Prefer finite positive stream duration, falling back cleanly when stream duration is 'N/A'
  const streamDur = parseFloat(videoStream.duration);
  const formatDur = parseFloat(probe.format?.duration);
  const durationSec =
    Number.isFinite(streamDur) && streamDur > 0
      ? streamDur
      : Number.isFinite(formatDur) && formatDur > 0
        ? formatDur
        : 0;

  return {
    path: mp4Path,
    width: isRotated90 ? rawH : rawW,
    height: isRotated90 ? rawW : rawH,
    fps,
    fpsFraction,
    durationSec,
    codec: videoStream.codec_name ?? 'unknown',
    hasAudio: audioStreams.length > 0,
    audioCodec: audioStream?.codec_name ?? null,
    audioCodecs: audioStreams.map((s) => s.codec_name || 'unknown'),
    hasGpmd: Boolean(gpmdStream),
    gpmdStreamIndex: gpmdStream ? gpmdStream.index : null,
    videoStartUtcSec,
    syncMethod,
    gpsFixQuality,
    creationTime,
  };
}
