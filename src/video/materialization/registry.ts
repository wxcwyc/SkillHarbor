import type { VideoSource } from "../types";
import type { OnlineMediaResolver } from "./types";

export type OnlineMediaResolverRegistry = {
  getResolver(source: VideoSource): OnlineMediaResolver | null;
};

export function createOnlineMediaResolverRegistry(
  resolvers: OnlineMediaResolver[],
): OnlineMediaResolverRegistry {
  const bySource = new Map(resolvers.map((resolver) => [resolver.source, resolver]));
  return {
    getResolver(source) {
      return bySource.get(source) ?? null;
    },
  };
}
