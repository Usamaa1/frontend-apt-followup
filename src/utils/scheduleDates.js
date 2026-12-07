/**
 * Generates 4 weeks of MWF & TTS class dates anchored from `customStartDateStr` (YYYY-MM-DD).
 * Defaults to the 1st of `monthStr` (e.g. "2026-12-01").
 *
 * Fixes the bug where months starting mid-week (e.g., Dec 1, 2026 = Tuesday)
 * skipped the first week's MWF classes and jumped straight to Dec 7.
 */
export function generateMonthWeekDates(monthStr, customStartDateStr = '') {
  const baseStr =
    customStartDateStr && customStartDateStr.startsWith(monthStr)
      ? customStartDateStr
      : customStartDateStr || `${monthStr}-01`;

  const [y, m, d] = baseStr.split('-').map(Number);
  const anchorDate = new Date(y, m - 1, d || 1);

  const MWF_DAYS = new Set([1, 3, 5]); // Mon, Wed, Fri
  const TTS_DAYS = new Set([2, 4, 6]); // Tue, Thu, Sat

  const formatISO = (dt) => {
    const yy = dt.getFullYear();
    const mm = String(dt.getMonth() + 1).padStart(2, '0');
    const dd = String(dt.getDate()).padStart(2, '0');
    return `${yy}-${mm}-${dd}`;
  };

  const formatHeader = (dt) => {
    const dd = String(dt.getDate()).padStart(2, '0');
    const mm = String(dt.getMonth() + 1).padStart(2, '0');
    return `${dd}-${mm}`;
  };

  const weeks = {};

  for (let w = 1; w <= 4; w++) {
    const weekStart = new Date(anchorDate);
    weekStart.setDate(anchorDate.getDate() + (w - 1) * 7);

    const mwfDates = [];
    const ttsDates = [];

    for (let offset = 0; offset < 7; offset++) {
      const current = new Date(weekStart);
      current.setDate(weekStart.getDate() + offset);
      const dayOfWeek = current.getDay();

      const item = {
        iso: formatISO(current),       // e.g. "2026-12-02"
        label: formatHeader(current),  // e.g. "02-12"
      };

      if (MWF_DAYS.has(dayOfWeek)) mwfDates.push(item);
      if (TTS_DAYS.has(dayOfWeek)) ttsDates.push(item);
    }

    weeks[w] = {
      MWF: mwfDates.slice(0, 3),
      TTS: ttsDates.slice(0, 3),
    };
  }

  return weeks;
}