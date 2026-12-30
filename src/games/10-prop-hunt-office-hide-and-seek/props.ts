import type { PropDef, PropTheme } from './types';

export const PROP_DEFS: PropDef[] = [
  // ========== MIDNIGHT OFFICE (12 Props) ==========
  {
    id: 'coffee_mug',
    label: 'Coffee Mug',
    theme: 'office',
    size: 'tiny',
    w: 22,
    h: 22,
    radius: 10,
    hp: 40,
    speedMult: 1.24,
    tauntPitch: 1.55,
    primaryColor: '#F4EFE6',
    secondaryColor: '#5B3A29',
    accentColor: '#34D399'
  },
  {
    id: 'stapler',
    label: 'Red Stapler',
    theme: 'office',
    size: 'tiny',
    w: 26,
    h: 14,
    radius: 10,
    hp: 40,
    speedMult: 1.26,
    tauntPitch: 1.65,
    primaryColor: '#E11D48',
    secondaryColor: '#94A3B8',
    accentColor: '#FECDD3'
  },
  {
    id: 'desk_lamp',
    label: 'Banker Lamp',
    theme: 'office',
    size: 'tiny',
    w: 26,
    h: 24,
    radius: 11,
    hp: 45,
    speedMult: 1.2,
    tauntPitch: 1.48,
    primaryColor: '#10B981',
    secondaryColor: '#D97706',
    accentColor: '#FEF08A'
  },
  {
    id: 'keyboard_tray',
    label: 'Mech Keyboard',
    theme: 'office',
    size: 'small',
    w: 44,
    h: 20,
    radius: 14,
    hp: 65,
    speedMult: 1.1,
    tauntPitch: 1.32,
    primaryColor: '#334155',
    secondaryColor: '#CBD5E1',
    accentColor: '#38BDF8'
  },
  {
    id: 'waste_bin',
    label: 'Mesh Bin',
    theme: 'office',
    size: 'small',
    w: 30,
    h: 30,
    radius: 14,
    hp: 70,
    speedMult: 1.08,
    tauntPitch: 1.22,
    primaryColor: '#475569',
    secondaryColor: '#1E293B',
    accentColor: '#94A3B8'
  },
  {
    id: 'potted_plant',
    label: 'Monstera Plant',
    theme: 'office',
    size: 'small',
    w: 38,
    h: 38,
    radius: 17,
    hp: 75,
    speedMult: 1.04,
    tauntPitch: 1.18,
    primaryColor: '#16A34A',
    secondaryColor: '#C26D4A',
    accentColor: '#4ADE80'
  },
  {
    id: 'swivel_chair',
    label: 'Swivel Chair',
    theme: 'office',
    size: 'medium',
    w: 44,
    h: 44,
    radius: 19,
    hp: 95,
    speedMult: 0.96,
    tauntPitch: 1.02,
    primaryColor: '#2563EB',
    secondaryColor: '#1E293B',
    accentColor: '#60A5FA'
  },
  {
    id: 'monitor_stack',
    label: 'Dual Monitors',
    theme: 'office',
    size: 'medium',
    w: 58,
    h: 28,
    radius: 19,
    hp: 100,
    speedMult: 0.94,
    tauntPitch: 1.0,
    primaryColor: '#1E293B',
    secondaryColor: '#0EA5E9',
    accentColor: '#7DD3FC'
  },
  {
    id: 'water_cooler',
    label: 'Water Cooler',
    theme: 'office',
    size: 'medium',
    w: 38,
    h: 38,
    radius: 18,
    hp: 105,
    speedMult: 0.9,
    tauntPitch: 0.92,
    primaryColor: '#E2E8F0',
    secondaryColor: '#38BDF8',
    accentColor: '#0EA5E9'
  },
  {
    id: 'office_printer',
    label: 'Laser Printer',
    theme: 'office',
    size: 'medium',
    w: 54,
    h: 40,
    radius: 21,
    hp: 115,
    speedMult: 0.88,
    tauntPitch: 0.88,
    primaryColor: '#CBD5E1',
    secondaryColor: '#334155',
    accentColor: '#22C55E'
  },
  {
    id: 'filing_cabinet',
    label: 'File Cabinet',
    theme: 'office',
    size: 'large',
    w: 56,
    h: 42,
    radius: 22,
    hp: 135,
    speedMult: 0.78,
    tauntPitch: 0.76,
    primaryColor: '#64748B',
    secondaryColor: '#334155',
    accentColor: '#F59E0B'
  },
  {
    id: 'executive_sofa',
    label: 'Leather Sofa',
    theme: 'office',
    size: 'large',
    w: 94,
    h: 44,
    radius: 24,
    hp: 155,
    speedMult: 0.72,
    tauntPitch: 0.65,
    primaryColor: '#92400E',
    secondaryColor: '#78350F',
    accentColor: '#D97706'
  },

  // ========== RETRO ARCADE (10 Props) ==========
  {
    id: 'token_cup',
    label: 'Token Cup',
    theme: 'arcade',
    size: 'tiny',
    w: 22,
    h: 22,
    radius: 10,
    hp: 40,
    speedMult: 1.25,
    tauntPitch: 1.62,
    primaryColor: '#FACC15',
    secondaryColor: '#E11D48',
    accentColor: '#FEF08A'
  },
  {
    id: 'joystick_box',
    label: 'Fight Stick',
    theme: 'arcade',
    size: 'tiny',
    w: 32,
    h: 20,
    radius: 11,
    hp: 45,
    speedMult: 1.22,
    tauntPitch: 1.5,
    primaryColor: '#1E1B4B',
    secondaryColor: '#F43F5E',
    accentColor: '#22D3EE'
  },
  {
    id: 'neon_cactus',
    label: 'Neon Cactus',
    theme: 'arcade',
    size: 'small',
    w: 32,
    h: 32,
    radius: 14,
    hp: 65,
    speedMult: 1.1,
    tauntPitch: 1.3,
    primaryColor: '#10B981',
    secondaryColor: '#D946EF',
    accentColor: '#6EE7B7'
  },
  {
    id: 'arcade_stool',
    label: 'Neon Stool',
    theme: 'arcade',
    size: 'small',
    w: 30,
    h: 30,
    radius: 14,
    hp: 70,
    speedMult: 1.09,
    tauntPitch: 1.25,
    primaryColor: '#F43F5E',
    secondaryColor: '#E2E8F0',
    accentColor: '#FBBF24'
  },
  {
    id: 'soda_trash_bin',
    label: 'Cup Bin',
    theme: 'arcade',
    size: 'small',
    w: 34,
    h: 34,
    radius: 15,
    hp: 75,
    speedMult: 1.05,
    tauntPitch: 1.15,
    primaryColor: '#6D28D9',
    secondaryColor: '#1E1B4B',
    accentColor: '#F472B6'
  },
  {
    id: 'popcorn_cart',
    label: 'Popcorn Cart',
    theme: 'arcade',
    size: 'medium',
    w: 48,
    h: 40,
    radius: 19,
    hp: 100,
    speedMult: 0.94,
    tauntPitch: 0.98,
    primaryColor: '#EF4444',
    secondaryColor: '#FEF3C7',
    accentColor: '#F59E0B'
  },
  {
    id: 'pinball_table',
    label: 'Pinball Table',
    theme: 'arcade',
    size: 'medium',
    w: 76,
    h: 44,
    radius: 21,
    hp: 115,
    speedMult: 0.86,
    tauntPitch: 0.85,
    primaryColor: '#312E81',
    secondaryColor: '#F472B6',
    accentColor: '#38BDF8'
  },
  {
    id: 'arcade_cabinet',
    label: 'Arcade Cab',
    theme: 'arcade',
    size: 'medium',
    w: 48,
    h: 44,
    radius: 20,
    hp: 110,
    speedMult: 0.9,
    tauntPitch: 0.9,
    primaryColor: '#1E293B',
    secondaryColor: '#22D3EE',
    accentColor: '#F43F5E'
  },
  {
    id: 'soda_machine',
    label: 'Soda Machine',
    theme: 'arcade',
    size: 'large',
    w: 56,
    h: 44,
    radius: 22,
    hp: 145,
    speedMult: 0.76,
    tauntPitch: 0.72,
    primaryColor: '#DC2626',
    secondaryColor: '#E0F2FE',
    accentColor: '#FACC15'
  },
  {
    id: 'prize_crane',
    label: 'Prize Crane',
    theme: 'arcade',
    size: 'large',
    w: 62,
    h: 58,
    radius: 25,
    hp: 155,
    speedMult: 0.72,
    tauntPitch: 0.66,
    primaryColor: '#EC4899',
    secondaryColor: '#A5F3FC',
    accentColor: '#FDE047'
  },

  // ========== CARGO WAREHOUSE (10 Props) ==========
  {
    id: 'paint_can',
    label: 'Paint Can',
    theme: 'warehouse',
    size: 'tiny',
    w: 22,
    h: 22,
    radius: 10,
    hp: 40,
    speedMult: 1.25,
    tauntPitch: 1.6,
    primaryColor: '#F59E0B',
    secondaryColor: '#CBD5E1',
    accentColor: '#FEF08A'
  },
  {
    id: 'hard_hat',
    label: 'Hard Hat',
    theme: 'warehouse',
    size: 'tiny',
    w: 26,
    h: 24,
    radius: 11,
    hp: 45,
    speedMult: 1.22,
    tauntPitch: 1.52,
    primaryColor: '#FACC15',
    secondaryColor: '#CA8A04',
    accentColor: '#FEF9C3'
  },
  {
    id: 'traffic_cone',
    label: 'Safety Cone',
    theme: 'warehouse',
    size: 'small',
    w: 28,
    h: 28,
    radius: 13,
    hp: 60,
    speedMult: 1.14,
    tauntPitch: 1.38,
    primaryColor: '#F97316',
    secondaryColor: '#F8FAFC',
    accentColor: '#FB923C'
  },
  {
    id: 'work_lamp',
    label: 'Flood Lamp',
    theme: 'warehouse',
    size: 'small',
    w: 32,
    h: 32,
    radius: 14,
    hp: 68,
    speedMult: 1.1,
    tauntPitch: 1.28,
    primaryColor: '#EAB308',
    secondaryColor: '#1E293B',
    accentColor: '#FEF08A'
  },
  {
    id: 'toolbox',
    label: 'Red Toolbox',
    theme: 'warehouse',
    size: 'small',
    w: 44,
    h: 24,
    radius: 15,
    hp: 75,
    speedMult: 1.06,
    tauntPitch: 1.18,
    primaryColor: '#DC2626',
    secondaryColor: '#475569',
    accentColor: '#FCA5A5'
  },
  {
    id: 'cardboard_box',
    label: 'Parcel Box',
    theme: 'warehouse',
    size: 'small',
    w: 36,
    h: 34,
    radius: 16,
    hp: 72,
    speedMult: 1.05,
    tauntPitch: 1.16,
    primaryColor: '#C29563',
    secondaryColor: '#9C7245',
    accentColor: '#EAD4B2'
  },
  {
    id: 'oil_barrel',
    label: 'Oil Barrel',
    theme: 'warehouse',
    size: 'medium',
    w: 38,
    h: 38,
    radius: 18,
    hp: 105,
    speedMult: 0.92,
    tauntPitch: 0.94,
    primaryColor: '#0284C7',
    secondaryColor: '#075985',
    accentColor: '#FACC15'
  },
  {
    id: 'wooden_crate',
    label: 'Timber Crate',
    theme: 'warehouse',
    size: 'medium',
    w: 52,
    h: 52,
    radius: 22,
    hp: 120,
    speedMult: 0.86,
    tauntPitch: 0.84,
    primaryColor: '#A16207',
    secondaryColor: '#713F12',
    accentColor: '#EAB308'
  },
  {
    id: 'shipping_pallet',
    label: 'Cargo Pallet',
    theme: 'warehouse',
    size: 'large',
    w: 74,
    h: 52,
    radius: 24,
    hp: 140,
    speedMult: 0.76,
    tauntPitch: 0.72,
    primaryColor: '#B4834E',
    secondaryColor: '#7C5329',
    accentColor: '#F59E0B'
  },
  {
    id: 'forklift_dock',
    label: 'Steel Cart',
    theme: 'warehouse',
    size: 'large',
    w: 78,
    h: 48,
    radius: 24,
    hp: 150,
    speedMult: 0.73,
    tauntPitch: 0.66,
    primaryColor: '#EAB308',
    secondaryColor: '#334155',
    accentColor: '#38BDF8'
  }
];

export const PROP_MAP: Map<string, PropDef> = new Map(PROP_DEFS.map((p) => [p.id, p]));

export function getPropDef(id: string): PropDef {
  return PROP_MAP.get(id) ?? PROP_DEFS[0];
}

export function getPropsForTheme(theme: PropTheme, tinyOnly: boolean): PropDef[] {
  return PROP_DEFS.filter(
    (p) => p.theme === theme && (!tinyOnly || p.size === 'tiny' || p.size === 'small')
  );
}

/**
 * Draw a stylized 2.5D top-down vector prop centered at (0, 0).
 * Identical rendering is used for BOTH real static props and disguised Hiders
 * so sharp-eyed Seekers must rely on placement, rotation, movement, and taunts!
 */
export function drawProp(
  ctx: CanvasRenderingContext2D,
  defId: string,
  x: number,
  y: number,
  angle: number,
  options?: {
    scale?: number;
    hitFlash?: number;
    morphFlash?: number;
    shadow?: boolean;
    dim?: number;
  }
): void {
  const def = getPropDef(defId);
  const scale = options?.scale ?? 1;
  const hitFlash = options?.hitFlash ?? 0;
  const morphFlash = options?.morphFlash ?? 0;
  const shadow = options?.shadow ?? true;

  ctx.save();
  ctx.translate(x, y);
  if (hitFlash > 0) {
    const wobble = Math.sin(hitFlash * 28) * hitFlash * 0.14;
    ctx.rotate(angle + wobble);
  } else {
    ctx.rotate(angle);
  }
  const bounce = morphFlash > 0 ? 1 + Math.sin(morphFlash * Math.PI) * 0.24 : 1;
  ctx.scale(scale * bounce, scale * bounce);

  const hw = def.w / 2;
  const hh = def.h / 2;

  // Ground contact shadow
  if (shadow) {
    ctx.fillStyle = 'rgba(2, 8, 12, 0.44)';
    ctx.beginPath();
    ctx.roundRect(-hw + 3, -hh + 4, def.w, def.h, Math.min(hw, hh) * 0.45);
    ctx.fill();
  }

  switch (def.id) {
    case 'coffee_mug': {
      // Handle
      ctx.strokeStyle = def.primaryColor;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(hw - 1, 0, 5, -Math.PI / 2, Math.PI / 2);
      ctx.stroke();
      // Cup rim
      ctx.fillStyle = def.primaryColor;
      ctx.beginPath();
      ctx.arc(0, 0, hw - 1, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = def.secondaryColor;
      ctx.beginPath();
      ctx.arc(0, 0, hw - 4.2, 0, Math.PI * 2);
      ctx.fill();
      // Tiny latte highlight
      ctx.strokeStyle = 'rgba(255,244,224,0.45)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(-1, -1, 3.5, 0.4, 2.3);
      ctx.stroke();
      break;
    }

    case 'stapler': {
      ctx.fillStyle = def.secondaryColor;
      ctx.beginPath(); ctx.roundRect(-hw, -hh, def.w, def.h, 4); ctx.fill();
      ctx.fillStyle = def.primaryColor;
      ctx.beginPath(); ctx.roundRect(-hw + 1, -hh + 1, def.w - 3, def.h - 2, 3.5); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.28)';
      ctx.fillRect(-hw + 4, -hh + 2.5, def.w - 11, 3);
      break;
    }

    case 'desk_lamp': {
      // Brass base
      ctx.fillStyle = def.secondaryColor;
      ctx.beginPath(); ctx.arc(-4, 0, 7, 0, Math.PI * 2); ctx.fill();
      // Warm glow halo
      ctx.fillStyle = 'rgba(254, 240, 138, 0.22)';
      ctx.beginPath(); ctx.arc(4, 0, 13, 0, Math.PI * 2); ctx.fill();
      // Emerald banker shade
      ctx.fillStyle = def.primaryColor;
      ctx.strokeStyle = '#065F46';
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.roundRect(-4, -9, 16, 18, 5); ctx.fill(); ctx.stroke();
      ctx.fillStyle = def.accentColor;
      ctx.fillRect(5, -6, 4, 12);
      break;
    }

    case 'keyboard_tray': {
      ctx.fillStyle = def.primaryColor;
      ctx.strokeStyle = '#0F172A';
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.roundRect(-hw, -hh, def.w, def.h, 4); ctx.fill(); ctx.stroke();
      // Key rows
      ctx.fillStyle = def.secondaryColor;
      for (let r = 0; r < 3; r++) {
        for (let c = 0; c < 9; c++) {
          ctx.fillRect(-hw + 3 + c * 4.2, -hh + 3 + r * 5, 3, 3.5);
        }
      }
      ctx.fillStyle = def.accentColor;
      ctx.fillRect(-hw + 14, hh - 4.5, 16, 2.5);
      break;
    }

    case 'waste_bin': {
      ctx.fillStyle = def.secondaryColor;
      ctx.beginPath(); ctx.arc(0, 0, hw - 1, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = def.accentColor;
      ctx.lineWidth = 2.5;
      ctx.stroke();
      // Crumpled papers inside
      ctx.fillStyle = '#E2E8F0';
      ctx.beginPath(); ctx.arc(-4, -3, 4.5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#F8FAFC';
      ctx.beginPath(); ctx.arc(4, 2, 4, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#FEF3C7';
      ctx.beginPath(); ctx.arc(-1, 5, 3.2, 0, Math.PI * 2); ctx.fill();
      break;
    }

    case 'potted_plant': {
      // Terracotta rim
      ctx.fillStyle = def.secondaryColor;
      ctx.beginPath(); ctx.arc(0, 0, 12, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#4A2C1D';
      ctx.beginPath(); ctx.arc(0, 0, 9.5, 0, Math.PI * 2); ctx.fill();
      // Lush leaves fan
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2 + 0.3;
        ctx.save();
        ctx.rotate(a);
        ctx.fillStyle = i % 2 === 0 ? def.primaryColor : def.accentColor;
        ctx.beginPath();
        ctx.ellipse(9, 0, 9.5, 5.2, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#14532D';
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(2, 0); ctx.lineTo(14, 0); ctx.stroke();
        ctx.restore();
      }
      ctx.fillStyle = '#22C55E';
      ctx.beginPath(); ctx.arc(0, 0, 4, 0, Math.PI * 2); ctx.fill();
      break;
    }

    case 'swivel_chair': {
      // 5 caster legs
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 3;
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a) * 18, Math.sin(a) * 18); ctx.stroke();
      }
      // Seat cushion
      ctx.fillStyle = def.primaryColor;
      ctx.strokeStyle = '#1E3A8A';
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.roundRect(-14, -14, 28, 28, 8); ctx.fill(); ctx.stroke();
      // Armrests
      ctx.fillStyle = def.secondaryColor;
      ctx.beginPath(); ctx.roundRect(-18, -11, 5, 22, 2.5); ctx.fill();
      ctx.beginPath(); ctx.roundRect(13, -11, 5, 22, 2.5); ctx.fill();
      // Backrest arc
      ctx.fillStyle = def.accentColor;
      ctx.beginPath(); ctx.roundRect(-15, -18, 30, 8, 4); ctx.fill();
      break;
    }

    case 'monitor_stack': {
      // Stand bar
      ctx.fillStyle = def.primaryColor;
      ctx.fillRect(-16, -4, 32, 8);
      // Left & right ultrawide angled screens
      [-1, 1].forEach((side) => {
        ctx.save();
        ctx.translate(side * 14, 1);
        ctx.rotate(side * -0.18);
        ctx.fillStyle = '#0F172A';
        ctx.beginPath(); ctx.roundRect(-14, -9, 28, 12, 3); ctx.fill();
        ctx.fillStyle = def.secondaryColor;
        ctx.fillRect(-12, -1, 24, 3.5);
        ctx.fillStyle = 'rgba(125,211,252,0.45)';
        ctx.fillRect(-11, -7, 16, 4);
        ctx.restore();
      });
      break;
    }

    case 'water_cooler': {
      ctx.fillStyle = def.primaryColor;
      ctx.strokeStyle = '#64748B';
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.roundRect(-hw, -hh, def.w, def.h, 8); ctx.fill(); ctx.stroke();
      // Drip tray taps
      ctx.fillStyle = '#EF4444'; ctx.fillRect(-9, hh - 7, 5, 4);
      ctx.fillStyle = '#3B82F6'; ctx.fillRect(4, hh - 7, 5, 4);
      // Glass water jug
      ctx.fillStyle = def.secondaryColor;
      ctx.beginPath(); ctx.arc(0, -2, 12.5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      ctx.beginPath(); ctx.arc(-4, -6, 4, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = def.accentColor;
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(0, -2, 8.5, 0, Math.PI * 2); ctx.stroke();
      break;
    }

    case 'office_printer': {
      ctx.fillStyle = def.primaryColor;
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.roundRect(-hw, -hh, def.w, def.h, 6); ctx.fill(); ctx.stroke();
      // Scanner glass lid
      ctx.fillStyle = '#94A3B8';
      ctx.beginPath(); ctx.roundRect(-hw + 5, -hh + 5, def.w - 18, def.h - 10, 3); ctx.fill();
      // Control panel & LED
      ctx.fillStyle = def.secondaryColor;
      ctx.beginPath(); ctx.roundRect(hw - 11, -hh + 6, 8, def.h - 12, 2); ctx.fill();
      ctx.fillStyle = def.accentColor;
      ctx.beginPath(); ctx.arc(hw - 7, -6, 2.2, 0, Math.PI * 2); ctx.fill();
      // Output paper sheet
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(-14, hh - 8, 22, 11);
      ctx.fillStyle = '#94A3B8';
      ctx.fillRect(-11, hh - 5, 14, 1.5);
      ctx.fillRect(-11, hh - 2, 10, 1.5);
      break;
    }

    case 'filing_cabinet': {
      ctx.fillStyle = def.primaryColor;
      ctx.strokeStyle = '#1E293B';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.roundRect(-hw, -hh, def.w, def.h, 4); ctx.fill(); ctx.stroke();
      // Top steel ribbing
      ctx.fillStyle = def.secondaryColor;
      ctx.fillRect(-hw + 4, -hh + 4, def.w - 8, 6);
      // Drawer handle edge & label card
      ctx.fillStyle = '#CBD5E1';
      ctx.fillRect(-12, hh - 5, 24, 3);
      ctx.fillStyle = def.accentColor;
      ctx.fillRect(-8, -4, 16, 10);
      ctx.fillStyle = '#1E293B';
      ctx.fillRect(-5, -1, 10, 1.5);
      ctx.fillRect(-5, 2, 7, 1.5);
      break;
    }

    case 'executive_sofa': {
      // Backrest
      ctx.fillStyle = def.secondaryColor;
      ctx.beginPath(); ctx.roundRect(-hw, -hh, def.w, 16, 6); ctx.fill();
      // Armrests
      ctx.beginPath(); ctx.roundRect(-hw, -hh, 14, def.h, 6); ctx.fill();
      ctx.beginPath(); ctx.roundRect(hw - 14, -hh, 14, def.h, 6); ctx.fill();
      // 3 stitched leather cushions
      ctx.fillStyle = def.primaryColor;
      const cw = (def.w - 30) / 3;
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.roundRect(-hw + 15 + i * cw + 1, -hh + 13, cw - 2, def.h - 16, 5);
        ctx.fill();
      }
      // Subtle specular stitch highlight
      ctx.strokeStyle = def.accentColor;
      ctx.lineWidth = 1.2;
      ctx.globalAlpha = 0.55;
      ctx.beginPath(); ctx.roundRect(-hw + 18, -hh + 16, def.w - 36, def.h - 22, 4); ctx.stroke();
      ctx.globalAlpha = 1;
      break;
    }

    case 'token_cup': {
      ctx.fillStyle = def.secondaryColor;
      ctx.beginPath(); ctx.arc(0, 0, hw - 1, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#3B0764';
      ctx.beginPath(); ctx.arc(0, 0, hw - 4, 0, Math.PI * 2); ctx.fill();
      // Gold tokens gleaming
      [[-3, -2], [3, 2], [2, -3], [-2, 3]].forEach(([tx, ty]) => {
        ctx.fillStyle = def.primaryColor;
        ctx.beginPath(); ctx.arc(tx, ty, 3, 0, Math.PI * 2); ctx.fill();
      });
      break;
    }

    case 'joystick_box': {
      ctx.fillStyle = def.primaryColor;
      ctx.strokeStyle = def.accentColor;
      ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.roundRect(-hw, -hh, def.w, def.h, 4); ctx.fill(); ctx.stroke();
      // Ball-top stick
      ctx.fillStyle = def.secondaryColor;
      ctx.beginPath(); ctx.arc(-8, 0, 5, 0, Math.PI * 2); ctx.fill();
      // Buttons
      [def.accentColor, '#FACC15', '#34D399', def.secondaryColor].forEach((col, i) => {
        ctx.fillStyle = col;
        ctx.beginPath(); ctx.arc(3 + (i % 2) * 6, (i < 2 ? -3.5 : 3.5), 2.4, 0, Math.PI * 2); ctx.fill();
      });
      break;
    }

    case 'neon_cactus': {
      ctx.fillStyle = def.secondaryColor;
      ctx.beginPath(); ctx.arc(0, 0, 11, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = def.primaryColor;
      ctx.beginPath(); ctx.arc(0, 0, 8, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(-10, 0, 5, 3.8, 0, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(10, 1, 4.8, 3.6, 0.2, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#F472B6';
      ctx.beginPath(); ctx.arc(0, -1, 2.8, 0, Math.PI * 2); ctx.fill();
      break;
    }

    case 'arcade_stool': {
      ctx.strokeStyle = def.secondaryColor;
      ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(0, 0, hw - 1, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = def.primaryColor;
      ctx.beginPath(); ctx.arc(0, 0, hw - 3.5, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.45)';
      ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.arc(0, 0, hw - 8, 0.4, 2.5); ctx.stroke();
      break;
    }

    case 'soda_trash_bin': {
      ctx.fillStyle = def.primaryColor;
      ctx.strokeStyle = def.accentColor;
      ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.roundRect(-hw, -hh, def.w, def.h, 7); ctx.fill(); ctx.stroke();
      ctx.fillStyle = def.secondaryColor;
      ctx.beginPath(); ctx.roundRect(-hw + 5, -hh + 6, def.w - 10, def.h - 14, 4); ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath(); ctx.arc(3, -1, 4, 0, Math.PI * 2); ctx.fill();
      break;
    }

    case 'popcorn_cart': {
      ctx.fillStyle = def.primaryColor;
      ctx.strokeStyle = '#7F1D1D';
      ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.roundRect(-hw, -hh, def.w, def.h, 5); ctx.fill(); ctx.stroke();
      // Stripes
      ctx.fillStyle = def.secondaryColor;
      for (let sx = -hw + 6; sx < hw - 4; sx += 12) {
        ctx.fillRect(sx, -hh + 1, 5, def.h - 2);
      }
      // Glass dome with fluffy popcorn
      ctx.fillStyle = '#FEF08A';
      ctx.beginPath(); ctx.arc(0, 0, 11, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.65)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      break;
    }

    case 'pinball_table': {
      ctx.fillStyle = def.primaryColor;
      ctx.strokeStyle = def.secondaryColor;
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.roundRect(-hw, -hh, def.w, def.h, 6); ctx.fill(); ctx.stroke();
      // Glass playfield lights
      ctx.fillStyle = '#0F172A';
      ctx.fillRect(-hw + 6, -hh + 5, def.w - 22, def.h - 10);
      [[-18, -7, '#F472B6'], [-6, 4, '#22D3EE'], [6, -6, '#FACC15'], [-18, 7, '#34D399']].forEach(([bx, by, col]) => {
        ctx.fillStyle = col as string;
        ctx.beginPath(); ctx.arc(bx as number, by as number, 4.5, 0, Math.PI * 2); ctx.fill();
      });
      // Backbox glow strip
      ctx.fillStyle = def.accentColor;
      ctx.fillRect(hw - 12, -hh + 4, 8, def.h - 8);
      break;
    }

    case 'arcade_cabinet': {
      ctx.fillStyle = def.primaryColor;
      ctx.strokeStyle = def.secondaryColor;
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.roundRect(-hw, -hh, def.w, def.h, 5); ctx.fill(); ctx.stroke();
      // Marquee top glow
      ctx.fillStyle = def.accentColor;
      ctx.fillRect(-hw + 4, -hh + 4, def.w - 8, 9);
      // Recessed CRT glow
      ctx.fillStyle = '#0B1224';
      ctx.fillRect(-hw + 6, -hh + 15, def.w - 12, 13);
      ctx.fillStyle = 'rgba(34,211,238,0.4)';
      ctx.fillRect(-hw + 9, -hh + 17, def.w - 18, 6);
      // Control deck
      ctx.fillStyle = '#334155';
      ctx.fillRect(-hw + 4, hh - 13, def.w - 8, 10);
      ctx.fillStyle = '#F43F5E'; ctx.beginPath(); ctx.arc(-9, hh - 8, 3, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#FACC15'; ctx.beginPath(); ctx.arc(7, hh - 8, 2.3, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#34D399'; ctx.beginPath(); ctx.arc(13, hh - 8, 2.3, 0, Math.PI * 2); ctx.fill();
      break;
    }

    case 'soda_machine': {
      ctx.fillStyle = def.primaryColor;
      ctx.strokeStyle = '#7F1D1D';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.roundRect(-hw, -hh, def.w, def.h, 6); ctx.fill(); ctx.stroke();
      // Glowing front display strip
      ctx.fillStyle = def.secondaryColor;
      ctx.fillRect(-hw + 6, hh - 10, def.w - 22, 6);
      // Top vents
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      for (let i = 0; i < 4; i++) ctx.fillRect(-hw + 7, -hh + 7 + i * 6, def.w - 14, 3);
      ctx.fillStyle = def.accentColor;
      ctx.fillRect(hw - 12, hh - 10, 7, 6);
      break;
    }

    case 'prize_crane': {
      ctx.fillStyle = def.primaryColor;
      ctx.strokeStyle = def.accentColor;
      ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.roundRect(-hw, -hh, def.w, def.h, 7); ctx.fill(); ctx.stroke();
      // Glass top & plushies
      ctx.fillStyle = 'rgba(165,243,252,0.22)';
      ctx.fillRect(-hw + 6, -hh + 6, def.w - 12, def.h - 12);
      [[-14, -10, '#F472B6'], [10, -12, '#FACC15'], [-10, 12, '#34D399'], [12, 10, '#A78BFA'], [0, 0, '#FB923C']].forEach(([px, py, col]) => {
        ctx.fillStyle = col as string;
        ctx.beginPath(); ctx.arc(px as number, py as number, 6, 0, Math.PI * 2); ctx.fill();
      });
      // Claw gantry rails
      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(-hw + 6, -4); ctx.lineTo(hw - 6, -4); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(4, -hh + 6); ctx.lineTo(4, hh - 6); ctx.stroke();
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath(); ctx.arc(4, -4, 4, 0, Math.PI * 2); ctx.fill();
      break;
    }

    case 'paint_can': {
      ctx.fillStyle = def.secondaryColor;
      ctx.beginPath(); ctx.arc(0, 0, hw - 0.5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = def.primaryColor;
      ctx.beginPath(); ctx.arc(0, 0, hw - 3, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = def.accentColor;
      ctx.beginPath(); ctx.arc(-2, -2, 3, 0, Math.PI * 2); ctx.fill();
      break;
    }

    case 'hard_hat': {
      ctx.fillStyle = def.secondaryColor;
      ctx.beginPath(); ctx.ellipse(0, 0, hw, hh, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = def.primaryColor;
      ctx.beginPath(); ctx.ellipse(0, -1, hw - 2.5, hh - 2.5, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = def.accentColor;
      ctx.beginPath(); ctx.roundRect(-3, -hh + 3, 6, def.h - 8, 3); ctx.fill();
      break;
    }

    case 'traffic_cone': {
      ctx.fillStyle = def.primaryColor;
      ctx.beginPath(); ctx.roundRect(-hw + 2, -hh + 2, def.w - 4, def.h - 4, 4); ctx.fill();
      ctx.fillStyle = def.secondaryColor;
      ctx.beginPath(); ctx.arc(0, 0, 9.5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = def.primaryColor;
      ctx.beginPath(); ctx.arc(0, 0, 6.2, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#0F172A';
      ctx.beginPath(); ctx.arc(0, 0, 2.2, 0, Math.PI * 2); ctx.fill();
      break;
    }

    case 'work_lamp': {
      ctx.strokeStyle = def.secondaryColor;
      ctx.lineWidth = 3;
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2;
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a) * 14, Math.sin(a) * 14); ctx.stroke();
      }
      ctx.fillStyle = 'rgba(254,240,138,0.22)';
      ctx.beginPath(); ctx.arc(0, 0, 15, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = def.primaryColor;
      ctx.beginPath(); ctx.roundRect(-9, -7, 18, 14, 4); ctx.fill();
      ctx.fillStyle = def.accentColor;
      ctx.fillRect(-6, -4, 12, 8);
      break;
    }

    case 'toolbox': {
      ctx.fillStyle = def.primaryColor;
      ctx.strokeStyle = '#7F1D1D';
      ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.roundRect(-hw, -hh, def.w, def.h, 4); ctx.fill(); ctx.stroke();
      // Center steel handle
      ctx.fillStyle = def.secondaryColor;
      ctx.beginPath(); ctx.roundRect(-11, -4, 22, 8, 3); ctx.fill();
      ctx.fillStyle = '#E2E8F0';
      ctx.fillRect(-13, hh - 4, 5, 3);
      ctx.fillRect(8, hh - 4, 5, 3);
      break;
    }

    case 'cardboard_box': {
      ctx.fillStyle = def.primaryColor;
      ctx.strokeStyle = def.secondaryColor;
      ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.roundRect(-hw, -hh, def.w, def.h, 2.5); ctx.fill(); ctx.stroke();
      // Packing tape strip
      ctx.fillStyle = def.accentColor;
      ctx.fillRect(-hw + 1, -4, def.w - 2, 8);
      // Fragile label
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(4, -hh + 4, 9, 6);
      break;
    }

    case 'oil_barrel': {
      ctx.fillStyle = def.primaryColor;
      ctx.strokeStyle = def.secondaryColor;
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(0, 0, hw - 1, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      // Hazard stripe & bungs
      ctx.strokeStyle = def.accentColor;
      ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.arc(0, 0, hw - 6, -0.7, 0.7); ctx.stroke();
      ctx.fillStyle = '#1E293B';
      ctx.beginPath(); ctx.arc(-6, -4, 3, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(6, 5, 2, 0, Math.PI * 2); ctx.fill();
      break;
    }

    case 'wooden_crate': {
      ctx.fillStyle = def.primaryColor;
      ctx.strokeStyle = def.secondaryColor;
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.roundRect(-hw, -hh, def.w, def.h, 3); ctx.fill(); ctx.stroke();
      // Planks
      ctx.strokeStyle = def.secondaryColor;
      ctx.lineWidth = 1.4;
      for (let py = -hh + 10; py < hh - 4; py += 11) {
        ctx.beginPath(); ctx.moveTo(-hw + 2, py); ctx.lineTo(hw - 2, py); ctx.stroke();
      }
      // Diagonal brace + frame
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(-hw + 6, -hh + 6); ctx.lineTo(hw - 6, hh - 6); ctx.stroke();
      ctx.strokeStyle = '#78350F';
      ctx.lineWidth = 4;
      ctx.strokeRect(-hw + 2, -hh + 2, def.w - 4, def.h - 4);
      break;
    }

    case 'shipping_pallet': {
      ctx.fillStyle = def.secondaryColor;
      ctx.fillRect(-hw + 4, -hh + 2, 8, def.h - 4);
      ctx.fillRect(-4, -hh + 2, 8, def.h - 4);
      ctx.fillRect(hw - 12, -hh + 2, 8, def.h - 4);
      // Slats
      ctx.fillStyle = def.primaryColor;
      for (let sy = -hh + 2; sy <= hh - 8; sy += 10) {
        ctx.fillRect(-hw, sy, def.w, 7);
      }
      // Strapping & label
      ctx.fillStyle = def.accentColor;
      ctx.fillRect(-hw + 14, -hh, 3, def.h);
      ctx.fillRect(hw - 17, -hh, 3, def.h);
      break;
    }

    case 'forklift_dock': {
      // Heavy yellow steel cart / dolly
      ctx.fillStyle = def.secondaryColor;
      ctx.beginPath(); ctx.roundRect(-hw + 4, -hh + 2, def.w - 8, def.h - 4, 6); ctx.fill();
      ctx.fillStyle = def.primaryColor;
      ctx.strokeStyle = '#713F12';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.roundRect(-hw, -hh + 5, def.w - 16, def.h - 10, 5); ctx.fill(); ctx.stroke();
      // Forks
      ctx.fillStyle = '#94A3B8';
      ctx.fillRect(hw - 18, -hh + 10, 18, 6);
      ctx.fillRect(hw - 18, hh - 16, 18, 6);
      // Beacon
      ctx.fillStyle = def.accentColor;
      ctx.beginPath(); ctx.arc(-hw + 16, 0, 5, 0, Math.PI * 2); ctx.fill();
      break;
    }
  }

  // Damage flash overlay (brief warm red pulse when blasted)
  if (hitFlash > 0) {
    ctx.globalAlpha = Math.min(0.65, hitFlash * 0.8);
    ctx.fillStyle = '#FB7185';
    ctx.beginPath();
    ctx.roundRect(-hw - 1, -hh - 1, def.w + 2, def.h + 2, Math.min(hw, hh) * 0.45);
    ctx.fill();
  }

  // Morph pop ring
  if (morphFlash > 0) {
    ctx.globalAlpha = morphFlash * 0.8;
    ctx.strokeStyle = '#34D399';
    ctx.lineWidth = 2.5;
    const expand = (1 - morphFlash) * 16;
    ctx.beginPath();
    ctx.roundRect(-hw - expand, -hh - expand, def.w + expand * 2, def.h + expand * 2, 10);
    ctx.stroke();
  }

  ctx.restore();
}
