export function publicUser<T extends { supabaseAuthUserId: string }>(user: T): Omit<T, "supabaseAuthUserId"> {
  const { supabaseAuthUserId: _internalAuthId, ...safeUser } = user;
  return safeUser;
}
