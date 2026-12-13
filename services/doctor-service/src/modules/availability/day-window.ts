import { ApiError } from "../../middleware/errors.js";
import { parseLocalDate } from "../../slots.js";
export function dayWindow(date: string): { from: string; to: string } {
  const midnight = parseLocalDate(date);
  if (midnight === null) throw new ApiError(400, "VALIDATION_ERROR", "Invalid local date");
  return {
    from: new Date(midnight - 7 * 3_600_000).toISOString(),
    to: new Date(midnight + 24 * 3_600_000 - 7 * 3_600_000).toISOString()
  };
}
