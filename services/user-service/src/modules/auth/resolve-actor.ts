import type express from "express";
import type { UserProfile, UserRepository } from "../../repository.js";
import type { AuthProvider } from "./provider.js";

export type ResolveActor = (req: express.Request) => Promise<{ profile: UserProfile; authUserId: string } | null>;

export function createActorResolver(provider: AuthProvider | null, repository: Pick<UserRepository, "findUserByAuthId">): ResolveActor {
  return async function resolveActor(req: express.Request): Promise<{ profile: UserProfile; authUserId: string } | null> {
    if (!provider) return null;
    const accessToken = req.header("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
    if (!accessToken) return null;
    try {
      const authUserId = await provider.verify(accessToken);
      if (!authUserId) return null;
      const profile = await repository.findUserByAuthId(authUserId);
      if (!profile) return null;
      return { profile, authUserId };
    } catch {
      return null;
    }
  };
}
