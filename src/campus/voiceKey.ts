// The key of a recorded line (story 2's voice files, public/assets/audio/voices/v2): the speaker's cast id and the
// line as written in the story data ({name} and {roll} unfilled). The game and scripts/voice-lines.mjs both use it,
// so a line whose wording changes simply has no recording until it is made again (the browser's voice reads it).
// No browser code here: Node imports this file too.

/** FNV-1a of `who` and `text`, as 8 hex digits. */
export function voiceKey(who: string, text: string): string {
  const s = `${who}\n${text}`;
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}
