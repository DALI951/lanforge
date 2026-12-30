import {
  getNextWaypoint,
  TERMINALS,
  VAN_ZONE,
  VAULT_CONSOLE
} from './map';
import {
  IN_DOWN,
  IN_EMP,
  IN_INTERACT,
  IN_LEFT,
  IN_RIGHT,
  IN_STEALTH,
  IN_UP,
  type AlarmState,
  type PlayerInput
} from './types';

export interface BotContextPlayer {
  id: string;
  x: number;
  y: number;
  downed: boolean;
  carrying: number;
  empCharges: number;
  empCd: number;
}

export interface BotContextGuard {
  x: number;
  y: number;
  state: 'patrol' | 'alert' | 'chase' | 'stunned';
}

export interface BotContextTerminal {
  id: 'cameras' | 'lasers';
  x: number;
  y: number;
  disableSec: number;
}

export interface BotContextBag {
  id: number;
  x: number;
  y: number;
  carrierId: string | null;
  secured: boolean;
}

export interface BotEvalContext {
  botIndex: number;
  alarm: AlarmState;
  empEnabled: boolean;
  vaultOpen: boolean;
  drillPlanted: boolean;
  lootSecured: number;
  lootGoal: number;
  players: BotContextPlayer[];
  guards: BotContextGuard[];
  terminals: BotContextTerminal[];
  bags: BotContextBag[];
}

export function computeBotInput(bot: BotContextPlayer, ctx: BotEvalContext): PlayerInput {
  if (bot.downed) {
    // Crawl slowly toward nearest standing teammate
    let nearest: BotContextPlayer | null = null;
    let bestD = Infinity;
    for (const p of ctx.players) {
      if (p.id === bot.id || p.downed) continue;
      const d = Math.hypot(p.x - bot.x, p.y - bot.y);
      if (d < bestD) {
        bestD = d;
        nearest = p;
      }
    }
    if (!nearest) return { bits: 0, aimAngle: 0 };
    return steerToward(bot.x, bot.y, nearest.x, nearest.y, false, false, false, ctx.vaultOpen);
  }

  // Check if an active guard is dangerously close -> trigger EMP if ready
  let triggerEmp = false;
  let guardNearby = false;
  for (const g of ctx.guards) {
    if (g.state === 'stunned') continue;
    const d = Math.hypot(g.x - bot.x, g.y - bot.y);
    if (d < 210) guardNearby = true;
    if (
      ctx.empEnabled &&
      bot.empCharges > 0 &&
      d < 135 &&
      (g.state === 'chase' || g.state === 'alert' || ctx.alarm === 'loud')
    ) {
      triggerEmp = true;
      break;
    }
  }

  // Priority 1: Revive nearest downed teammate
  let downedMate: BotContextPlayer | null = null;
  let downedDist = Infinity;
  for (const p of ctx.players) {
    if (p.id === bot.id || !p.downed) continue;
    const d = Math.hypot(p.x - bot.x, p.y - bot.y);
    if (d < downedDist) {
      downedDist = d;
      downedMate = p;
    }
  }
  if (downedMate) {
    const close = downedDist < 44;
    return steerToward(
      bot.x,
      bot.y,
      downedMate.x,
      downedMate.y,
      close,
      triggerEmp,
      false,
      ctx.vaultOpen
    );
  }

  // Priority 2: If carrying a gold bag, haul it to the Getaway Van!
  if (bot.carrying >= 0) {
    const distVan = Math.hypot(VAN_ZONE.cx - bot.x, VAN_ZONE.cy - bot.y);
    const sneak = ctx.alarm === 'stealth' && guardNearby && distVan > 120;
    return steerToward(
      bot.x,
      bot.y,
      VAN_ZONE.cx,
      VAN_ZONE.cy,
      false,
      triggerEmp,
      sneak,
      ctx.vaultOpen
    );
  }

  // Priority 3: If quota reached, extract to Getaway Van!
  if (ctx.lootSecured >= ctx.lootGoal) {
    const targetX = VAN_ZONE.cx + ((ctx.botIndex % 3) - 1) * 42;
    const targetY = VAN_ZONE.cy;
    return steerToward(bot.x, bot.y, targetX, targetY, false, triggerEmp, false, ctx.vaultOpen);
  }

  // Priority 4: If Vault is open, grab nearest available gold bag!
  if (ctx.vaultOpen) {
    let bestBag: BotContextBag | null = null;
    let bestD = Infinity;
    for (const b of ctx.bags) {
      if (b.secured || b.carrierId !== null) continue;
      const d = Math.hypot(b.x - bot.x, b.y - bot.y);
      if (d < bestD) {
        bestD = d;
        bestBag = b;
      }
    }
    if (bestBag) {
      const close = bestD < 42;
      const sneak = ctx.alarm === 'stealth' && guardNearby && !close;
      return steerToward(
        bot.x,
        bot.y,
        bestBag.x,
        bestBag.y,
        close,
        triggerEmp,
        sneak,
        ctx.vaultOpen
      );
    }
  }

  // Priority 5: Hack security terminals if offline timer is low
  const laserTerm = ctx.terminals.find((t) => t.id === 'lasers');
  const camTerm = ctx.terminals.find((t) => t.id === 'cameras');
  const wantLaserHack = laserTerm && laserTerm.disableSec < 3;
  const wantCamHack = camTerm && camTerm.disableSec < 3 && ctx.alarm !== 'loud';

  if (wantLaserHack && (ctx.botIndex % 2 === 0 || !wantCamHack)) {
    const tDef = TERMINALS.find((t) => t.id === 'lasers')!;
    const d = Math.hypot(tDef.x - bot.x, tDef.y - bot.y);
    const close = d < tDef.radius - 6;
    const sneak = ctx.alarm === 'stealth' && guardNearby && !close;
    return steerToward(bot.x, bot.y, tDef.x, tDef.y, close, triggerEmp, sneak, ctx.vaultOpen);
  }

  if (wantCamHack && ctx.botIndex % 2 === 1) {
    const tDef = TERMINALS.find((t) => t.id === 'cameras')!;
    const d = Math.hypot(tDef.x - bot.x, tDef.y - bot.y);
    const close = d < tDef.radius - 6;
    const sneak = ctx.alarm === 'stealth' && guardNearby && !close;
    return steerToward(bot.x, bot.y, tDef.x, tDef.y, close, triggerEmp, sneak, ctx.vaultOpen);
  }

  // Priority 6: Plant or boost the Thermal Drill at the Vault Console
  if (!ctx.vaultOpen) {
    const d = Math.hypot(VAULT_CONSOLE.x - bot.x, VAULT_CONSOLE.y - bot.y);
    const close = d < VAULT_CONSOLE.radius - 8;
    const sneak = ctx.alarm === 'stealth' && guardNearby && !close;
    return steerToward(
      bot.x,
      bot.y,
      VAULT_CONSOLE.x,
      VAULT_CONSOLE.y,
      close,
      triggerEmp,
      sneak,
      ctx.vaultOpen
    );
  }

  // Fallback: stay near van
  return steerToward(bot.x, bot.y, VAN_ZONE.cx, VAN_ZONE.cy, false, triggerEmp, false, ctx.vaultOpen);
}

function steerToward(
  x: number,
  y: number,
  tx: number,
  ty: number,
  interact: boolean,
  emp: boolean,
  sneak: boolean,
  vaultOpen: boolean
): PlayerInput {
  let bits = 0;
  if (interact) bits |= IN_INTERACT;
  if (emp) bits |= IN_EMP;
  if (sneak) bits |= IN_STEALTH;

  const wp = getNextWaypoint(x, y, tx, ty, vaultOpen);
  const dx = wp.x - x;
  const dy = wp.y - y;
  const dist = Math.hypot(dx, dy);
  const aimAngle = Math.atan2(ty - y, tx - x);

  if (dist > 14 && !interact) {
    if (dx < -8) bits |= IN_LEFT;
    if (dx > 8) bits |= IN_RIGHT;
    if (dy < -8) bits |= IN_UP;
    if (dy > 8) bits |= IN_DOWN;
  }

  return {
    bits,
    aimAngle: Math.round(aimAngle * 100) / 100
  };
}
