import type { ProviderInfo } from "../../shared/types.ts";
import { type GuideProvider, ProviderError } from "./types.ts";

export class ProviderRegistry {
  private readonly providers = new Map<string, GuideProvider>();

  constructor(providers: GuideProvider[]) {
    for (const p of providers) this.register(p);
  }

  register(provider: GuideProvider): void {
    if (this.providers.has(provider.id)) throw new Error(`Provider ${provider.id} is already registered`);
    this.providers.set(provider.id, provider);
  }

  get(id: string): GuideProvider {
    const p = this.providers.get(id);
    if (!p) throw new ProviderError("not-configured", `Unknown provider "${id}". Choose one in Settings.`);
    return p;
  }

  has(id: string): boolean {
    return this.providers.has(id);
  }

  list(): ProviderInfo[] {
    return [...this.providers.values()].map(({ id, label, models }) => ({ id, label, models: [...models] }));
  }
}
