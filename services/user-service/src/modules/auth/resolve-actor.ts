import type express from "express";
import type { UserProfile, UserRepository } from "../../repository.js";
import { providerSessionId, type AuthProvider } from "./provider.js";

export type ResolveActor = (req: express.Request) => Promise<{ profile: UserProfile; authUserId: string } | null>;

export function createActorResolver(provider: AuthProvider | null, repository: Pick<UserRepository, "findUserByAuthId"> & Partial<Pick<UserRepository, "findSessionByProviderId">>): ResolveActor {
  return async function resolveActor(req: express.Request): Promise<{ profile: UserProfile; authUserId: string } | null> {
    if (!provider) return null;
    const accessToken = req.header("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
    if (!accessToken) return null;
    try {
      const authUserId = await provider.verify(accessToken);
      if (!authUserId) return null;
      const profile = await repository.findUserByAuthId(authUserId);
      if (!profile || profile.status !== "ACTIVE") return null;
      if (repository.findSessionByProviderId) {
        const providerId = providerSessionId(accessToken);
        const session = providerId ? await repository.findSessionByProviderId(profile.id, providerId) : null;
        if (!session || session.role !== profile.role || session.id !== req.header("x-session-id")) return null;
      }
      return { profile, authUserId };
    } catch {
      return null;
    }
  };
}
