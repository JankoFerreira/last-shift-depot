export type DifficultyId = 'easy' | 'moderate' | 'hard' | 'expert';

export interface Difficulty {
  id: DifficultyId;
  label: string;
  blurb: string;
  enemyHp: number; // multiplier
  enemyDamage: number; // multiplier on damage dealt to the player
  enemySpeed: number;
  count: number; // multiplier on enemies per wave
  robotAccuracy: number; // 0..1, chance-ish a bolt is aimed true
  robotFireInterval: number; // seconds between robot bursts
  robotAimTime: number; // laser telegraph duration
  heavyWindup: number; // seconds added to the heavy drone wind-up
  medkitRespawn: number;
  waveHeal: number;
  scoreMul: number;
}

export const DIFFICULTIES: Record<DifficultyId, Difficulty> = {
  easy: {
    id: 'easy',
    label: 'Easy',
    blurb: 'Fewer, slower drones. Robots miss a lot.',
    enemyHp: 0.75,
    enemyDamage: 0.5,
    enemySpeed: 0.85,
    count: 0.7,
    robotAccuracy: 0.3,
    robotFireInterval: 2.0,
    robotAimTime: 1.0,
    heavyWindup: 0.35,
    medkitRespawn: 12,
    waveHeal: 30,
    scoreMul: 0.75,
  },
  moderate: {
    id: 'moderate',
    label: 'Moderate',
    blurb: 'The intended experience.',
    enemyHp: 1,
    enemyDamage: 1,
    enemySpeed: 1,
    count: 1,
    robotAccuracy: 0.55,
    robotFireInterval: 1.5,
    robotAimTime: 0.75,
    heavyWindup: 0,
    medkitRespawn: 18,
    waveHeal: 15,
    scoreMul: 1,
  },
  hard: {
    id: 'hard',
    label: 'Hard',
    blurb: 'Tougher enemies that hit harder and come in numbers.',
    enemyHp: 1.3,
    enemyDamage: 1.4,
    enemySpeed: 1.1,
    count: 1.25,
    robotAccuracy: 0.72,
    robotFireInterval: 1.2,
    robotAimTime: 0.6,
    heavyWindup: -0.1,
    medkitRespawn: 25,
    waveHeal: 10,
    scoreMul: 1.5,
  },
  expert: {
    id: 'expert',
    label: 'Expert',
    blurb: 'Relentless. Robots rarely miss. Every medkit counts.',
    enemyHp: 1.6,
    enemyDamage: 2.0,
    enemySpeed: 1.2,
    count: 1.5,
    robotAccuracy: 0.85,
    robotFireInterval: 0.95,
    robotAimTime: 0.5,
    heavyWindup: -0.2,
    medkitRespawn: 35,
    waveHeal: 0,
    scoreMul: 2,
  },
};

export const DIFFICULTY_ORDER: DifficultyId[] = ['easy', 'moderate', 'hard', 'expert'];
