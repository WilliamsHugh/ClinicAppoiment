export function success<T>(data: T) {
  return { success: true, data };
}

export function error(code: string, message: string, details: unknown[] = []) {
  return { success: false, error: { code, message, details } };
}
