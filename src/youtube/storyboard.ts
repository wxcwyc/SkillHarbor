type FetchLike = typeof fetch;

export type StoryboardFrame = {
  url: string;
  startMs: number;
  endMs: number;
};

type StoryboardLevel = {
  urlTemplate: string; // contains $M for sprite sheet index
  cols: number;
  rows: number;
  frameMs: number;     // ms per frame
  totalFrames: number;
};

// YouTube embeds ytInitialPlayerResponse JSON in the page HTML.
function extractPlayerResponse(html: string): unknown | null {
  const match = html.match(/ytInitialPlayerResponse\s*=\s*(\{.+?\});(?:\s*(?:var|const|let)\s|<\/script>)/s);
  if (!match?.[1]) return null;
  try {
    return JSON.parse(match[1]);
  } catch {
    return null;
  }
}

// Spec format: "baseUrl|w#h#ms#cols#rows#count#suffix|w#h#ms#cols#rows#count#suffix|..."
// baseUrl contains $M = sprite sheet index
function parseStoryboardSpec(spec: string): StoryboardLevel[] {
  const parts = spec.split("|");
  const baseUrl = parts[0];
  if (!baseUrl) return [];

  const levels: StoryboardLevel[] = [];

  for (let i = 1; i < parts.length; i++) {
    const segment = parts[i];
    if (!segment) continue;
    const fields = segment.split("#");
    if (fields.length < 6) continue;

    const cols = Number(fields[3]);
    const rows = Number(fields[4]);
    const frameMs = Number(fields[2]);
    const totalFrames = Number(fields[5]);

    if (!cols || !rows || !frameMs || !totalFrames) continue;

    // Replace $N with 0-based level index in the base URL
    const levelUrl = baseUrl.replace(/\$L/g, String(i - 1));

    levels.push({ urlTemplate: levelUrl, cols, rows, frameMs, totalFrames });
  }

  return levels;
}

// Pick the highest-resolution level that has actual frames
function pickBestLevel(levels: StoryboardLevel[]): StoryboardLevel | null {
  return levels.filter((l) => l.totalFrames > 0).at(-1) ?? null;
}

function buildFrameUrls(level: StoryboardLevel): StoryboardFrame[] {
  const frames: StoryboardFrame[] = [];
  const framesPerSheet = level.cols * level.rows;
  const totalSheets = Math.ceil(level.totalFrames / framesPerSheet);

  for (let sheet = 0; sheet < totalSheets; sheet++) {
    const sheetUrl = level.urlTemplate.replace(/\$M/g, String(sheet));
    const framesInSheet = Math.min(framesPerSheet, level.totalFrames - sheet * framesPerSheet);

    for (let f = 0; f < framesInSheet; f++) {
      const globalIndex = sheet * framesPerSheet + f;
      const startMs = globalIndex * level.frameMs;
      frames.push({
        url: sheetUrl,
        startMs,
        endMs: startMs + level.frameMs
      });
    }
  }

  return frames;
}

// Evenly sample up to maxFrames from the full frame list, skipping the first frame (often black).
export function sampleFrames(frames: StoryboardFrame[], maxFrames: number): StoryboardFrame[] {
  if (frames.length === 0) return [];
  const usable = frames.slice(1); // skip first frame (often intro/black)
  if (usable.length <= maxFrames) return usable;
  const step = usable.length / maxFrames;
  return Array.from({ length: maxFrames }, (_, i) => usable[Math.round(i * step)]!);
}

// Returns unique sprite-sheet image URLs in chronological order (each is a grid of frames).
export function uniqueSheetUrls(frames: StoryboardFrame[]): string[] {
  const seen = new Set<string>();
  const urls: string[] = [];
  for (const f of frames) {
    if (!seen.has(f.url)) {
      seen.add(f.url);
      urls.push(f.url);
    }
  }
  return urls;
}

export async function fetchYoutubeStoryboardFrames(
  videoId: string,
  options?: { fetchImpl?: FetchLike; maxFrames?: number }
): Promise<StoryboardFrame[]> {
  const fetchImpl = options?.fetchImpl ?? fetch;
  const maxFrames = options?.maxFrames ?? 20;

  let html: string;
  try {
    const res = await fetchImpl(`https://www.youtube.com/watch?v=${videoId}`, {
      headers: { "Accept-Language": "en-US", "User-Agent": "Mozilla/5.0" }
    });
    if (!res.ok) return [];
    html = await res.text();
  } catch {
    return [];
  }

  const playerResponse = extractPlayerResponse(html);
  if (!playerResponse || typeof playerResponse !== "object") return [];

  const spec = (
    playerResponse as {
      storyboards?: {
        playerStoryboardSpecRenderer?: { spec?: string };
      };
    }
  )?.storyboards?.playerStoryboardSpecRenderer?.spec;

  if (!spec) return [];

  const levels = parseStoryboardSpec(spec);
  const best = pickBestLevel(levels);
  if (!best) return [];

  const allFrames = buildFrameUrls(best);
  return sampleFrames(allFrames, maxFrames);
}
