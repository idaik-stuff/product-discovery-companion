import type { SettingsUpdate, SettingsView, SimulatedMode } from "../shared/types.ts";
import type { ProviderRegistry } from "./providers/registry.ts";
import type { ProviderCallOptions } from "./providers/types.ts";
import { KeyStore } from "./secrets/key-store.ts";
import type { Store } from "./storage/store.ts";

/** Preferred default; otherwise the first registered provider. */
const PREFERRED_PROVIDER = "claude-code";
const MODES: readonly SimulatedMode[] = ["normal", "fail", "timeout"];

export class SettingsError extends Error {}

export class SettingsService {
  private readonly keys: KeyStore;

  constructor(
    private readonly store: Store,
    private readonly registry: ProviderRegistry,
  ) {
    this.keys = new KeyStore(store);
  }

  providerId(): string {
    const id = this.store.getSetting("provider");
    if (id && this.registry.has(id)) return id;
    if (this.registry.has(PREFERRED_PROVIDER)) return PREFERRED_PROVIDER;
    const first = this.registry.list()[0];
    if (!first) throw new SettingsError("No suggestion provider is available");
    return first.id;
  }

  model(): string {
    const models = this.registry.get(this.providerId()).models;
    const stored = this.store.getSetting("model");
    return stored && models.includes(stored) ? stored : (models[0] ?? "");
  }

  simulatedMode(): SimulatedMode {
    const mode = this.store.getSetting("simulated_mode") as SimulatedMode | null;
    return mode && MODES.includes(mode) ? mode : "normal";
  }

  /** Options for the current provider call. The key is included only for providers that use one. */
  callOptions(): ProviderCallOptions {
    const provider = this.registry.get(this.providerId());
    const options: ProviderCallOptions = { model: this.model(), simulatedMode: this.simulatedMode() };
    if (provider.usesApiKey) {
      const key = this.keys.reveal();
      if (key) options.apiKey = key;
    }
    return options;
  }

  view(): SettingsView {
    return {
      provider: this.providerId(),
      model: this.model(),
      simulatedMode: this.simulatedMode(),
      apiKeyMasked: this.keys.masked(),
      providers: this.registry.list(),
    };
  }

  update(update: SettingsUpdate): SettingsView {
    this.store.tx(() => {
      if (update.provider !== undefined) {
        if (!this.registry.has(update.provider)) throw new SettingsError(`Unknown provider "${update.provider}"`);
        this.store.setSetting("provider", update.provider);
      }
      if (update.model !== undefined) {
        const models = this.registry.get(this.providerId()).models;
        if (!models.includes(update.model)) throw new SettingsError(`Unknown model "${update.model}" for this provider`);
        this.store.setSetting("model", update.model);
      }
      if (update.simulatedMode !== undefined) {
        if (!MODES.includes(update.simulatedMode)) throw new SettingsError(`Unknown mode "${update.simulatedMode}"`);
        this.store.setSetting("simulated_mode", update.simulatedMode);
      }
      if (update.apiKey !== undefined) this.keys.set(update.apiKey);
    });
    return this.view();
  }
}
