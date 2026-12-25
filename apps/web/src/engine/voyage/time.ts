/** Hours, minutes and seconds, as the crew counted them. */
export function missionTime(t: number): string {
  const s = Math.max(0, Math.floor(t + 1e-6));
  const two = (n: number) => String(n).padStart(2, '0');
  return `${two(Math.floor(s / 3600))}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`;
}
export function secondsOf(time: string): number {
  const [h = 0, m = 0, s = 0] = time.split(':').map(Number);
  return h * 3600 + m * 60 + s;
}
