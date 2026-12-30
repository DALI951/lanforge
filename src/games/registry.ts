import type { BuiltInGameModule } from './sdk';

// Zero-collision auto-discovery: any folder under src/games/<game-id>/index.tsx
// exporting `gameModule: BuiltInGameModule` is registered automatically!
const discovered = import.meta.glob<{ gameModule?: BuiltInGameModule }>('./*/index.tsx', {
  eager: true
});

const moduleMap = new Map<string, BuiltInGameModule>();

for (const mod of Object.values(discovered)) {
  if (mod?.gameModule?.id && mod.gameModule.Stage) {
    moduleMap.set(mod.gameModule.id, mod.gameModule);
  }
}

export function getBuiltInGameModule(gameId: string): BuiltInGameModule | undefined {
  return moduleMap.get(gameId);
}

export function listBuiltInGameModules(): BuiltInGameModule[] {
  return Array.from(moduleMap.values());
}
