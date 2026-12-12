/**
 * Meeting summary built in the browser from the caption transcript and
 * chat: an extractive summary (the most representative sentences), the
 * questions that were asked, and likely action items. It is deterministic
 * and runs offline; no third-party AI service is called.
 */

const STOP_WORDS = new Set(
  "a an and are as at be but by for from has have i if in into is it its me my no not of on or our so that the their them then there these they this to was we were what when which who will with you your just like okay ok yeah um uh".split(" "),
);

const ACTION_PATTERN = /\b(will|we'll|i'll|you'll|need to|needs to|should|let's|lets|action item|todo|to do|follow up|by (monday|tuesday|wednesday|thursday|friday|tomorrow|next week|eod))\b/i;

export interface MeetingSummary {
  keyPoints: string[];
  questions: string[];
  actionItems: string[];
  wordCount: number;
}

function sentences(text: string): string[] {
  return text
    .split(/\n+|(?<=[.!?])\s+/)
    .map(sentence => sentence.trim())
    .filter(sentence => sentence.split(/\s+/).length >= 3);
}

function words(text: string): string[] {
  return text.toLowerCase().match(/[a-z0-9']+/g)?.filter(word => !STOP_WORDS.has(word) && word.length > 2) ?? [];
}

/** Lines are "Speaker: text"; the speaker name is kept for attribution. */
export function summarise(lines: string[]): MeetingSummary {
  const all = lines.flatMap(line => {
    const match = /^([^:]{1,60}):\s*(.*)$/.exec(line);
    const speaker = match ? match[1] : "";
    const body = match ? match[2] : line;
    return sentences(body).map(sentence => ({ speaker, sentence }));
  });
  const frequency = new Map<string, number>();
  for (const { sentence } of all) for (const word of words(sentence)) frequency.set(word, (frequency.get(word) ?? 0) + 1);

  const scored = all
    .map((item, index) => {
      const tokens = words(item.sentence);
      const score = tokens.reduce((total, word) => total + (frequency.get(word) ?? 0), 0) / Math.max(4, tokens.length);
      return { ...item, index, score };
    })
    .filter(item => !item.sentence.endsWith("?"));
  const keyPoints = [...scored]
    .sort((a, b) => b.score - a.score)
    .slice(0, 5)
    .sort((a, b) => a.index - b.index)
    .map(item => (item.speaker ? `${item.speaker}: ${item.sentence}` : item.sentence));

  const questions = all
    .filter(item => item.sentence.endsWith("?"))
    .slice(-8)
    .map(item => (item.speaker ? `${item.speaker} asked: ${item.sentence}` : item.sentence));

  const actionItems = all
    .filter(item => ACTION_PATTERN.test(item.sentence) && !item.sentence.endsWith("?"))
    .slice(-8)
    .map(item => (item.speaker ? `${item.speaker}: ${item.sentence}` : item.sentence));

  const wordCount = lines.join(" ").split(/\s+/).filter(Boolean).length;
  return { keyPoints, questions, actionItems, wordCount };
}
