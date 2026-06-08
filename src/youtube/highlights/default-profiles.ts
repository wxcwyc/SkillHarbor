import type { GameGenre, HighlightProfile } from "./profile-types";

const DEFAULT_OUTPUT = {
  targetCount: 8,
  minClipMs: 8_000,
  maxClipMs: 45_000,
  paddingBeforeMs: 3_500,
  paddingAfterMs: 5_000,
  mergeGapMs: 6_000
};

const DEFAULT_AI_REFINE = {
  enabled: true,
  topPercent: 20,
  maxCandidates: 24,
  tasks: ["rerank", "reason", "title", "voiceover"] as const
};

const BASE_SIGNALS = {
  transcript: 0.2,
  metadata: 0.15,
  audioPeak: 0.2,
  silenceBreak: 0.1,
  subtitleDensity: 0.15,
  emotion: 0.15,
  sceneChange: 0.12,
  frameOcr: 0.2,
  hud: 0.15,
  commentsHeat: 0.1,
  manualMarkers: 1
};

function makeGenreProfile(input: {
  id: string;
  name: string;
  genre: GameGenre;
  priority: number;
  titleKeywords: string[];
  ocrKeywords: string[];
  transcriptKeywords: string[];
  highlightDefinition: string;
  signals?: Partial<HighlightProfile["signals"]>;
  rules: HighlightProfile["rules"];
}): HighlightProfile {
  return {
    id: input.id,
    name: input.name,
    scope: "genre",
    genre: input.genre,
    gameTitle: null,
    priority: input.priority,
    classificationHints: {
      titleKeywords: input.titleKeywords,
      descriptionKeywords: input.titleKeywords,
      ocrKeywords: input.ocrKeywords,
      transcriptKeywords: input.transcriptKeywords,
      minConfidence: 0.72
    },
    signals: {
      ...BASE_SIGNALS,
      ...input.signals
    },
    aiRefine: {
      ...DEFAULT_AI_REFINE,
      tasks: [...DEFAULT_AI_REFINE.tasks]
    },
    rules: input.rules,
    output: DEFAULT_OUTPUT,
    highlightDefinition: input.highlightDefinition
  };
}

export const DEFAULT_HIGHLIGHT_PROFILES: HighlightProfile[] = [
  makeGenreProfile({
    id: "genre.fps.default",
    name: "FPS 通用高光",
    genre: "fps",
    priority: 100,
    titleKeywords: ["fps", "valorant", "cs2", "apex", "warzone", "fortnite", "pubg"],
    ocrKeywords: ["headshot", "eliminated", "clutch", "victory", "ace"],
    transcriptKeywords: ["clutch", "one tap", "rotate", "push", "headshot"],
    highlightDefinition: "A highlight is an intense combat moment: clutch plays, headshots, multiple eliminations, or decisive round-winning actions. Each clip should capture peak action lasting 15-60 seconds. Prioritise moments with highest tension or skill expression.",
    signals: {
      audioPeak: 0.25,
      frameOcr: 0.25,
      hud: 0.35
    },
    rules: [
      {
        id: "multi-kill",
        label: "连杀",
        when: {
          ocrAny: ["double kill", "triple kill", "quadra kill", "ace"],
          audioPeak: true
        },
        score: 0.9
      },
      {
        id: "clutch",
        label: "残局/反杀",
        when: {
          ocrAny: ["clutch", "1v2", "1v3"],
          transcriptAny: ["clutch", "last player", "one versus"]
        },
        score: 0.95
      }
    ]
  }),
  makeGenreProfile({
    id: "genre.moba.default",
    name: "MOBA 通用高光",
    genre: "moba",
    priority: 95,
    titleKeywords: ["moba", "league of legends", "lol", "dota", "mobile legends", "王者荣耀"],
    ocrKeywords: ["double kill", "triple kill", "baron", "dragon", "victory", "defeat"],
    transcriptKeywords: ["team fight", "dragon", "baron", "gank", "push", "团战", "抢龙"],
    highlightDefinition: "A highlight is a team fight, objective steal (Baron/Dragon), game-deciding gank, or multi-kill. Each clip captures a decisive player action and its immediate outcome, lasting 30-90 seconds.",
    signals: {
      frameOcr: 0.25,
      hud: 0.3,
      sceneChange: 0.18
    },
    rules: [
      {
        id: "team-fight",
        label: "团战",
        when: {
          transcriptAny: ["team fight", "fight", "团战"],
          audioPeak: true
        },
        score: 0.86
      },
      {
        id: "objective-steal",
        label: "关键资源争夺",
        when: {
          ocrAny: ["baron", "dragon", "lord", "roshan"],
          transcriptAny: ["steal", "抢龙", "抢资源"]
        },
        score: 0.9
      }
    ]
  }),
  makeGenreProfile({
    id: "genre.racing.default",
    name: "竞速游戏通用高光",
    genre: "racing",
    priority: 90,
    titleKeywords: ["racing", "race", "forza", "gran turismo", "need for speed", "竞速"],
    ocrKeywords: ["lap", "finish", "overtake", "record"],
    transcriptKeywords: ["overtake", "lap", "record", "crash", "超车", "破纪录"],
    highlightDefinition: "A highlight is an overtake, crash, record-breaking lap, or dramatic finish. Each clip captures a race-defining moment lasting 15-45 seconds.",
    signals: {
      sceneChange: 0.24,
      audioPeak: 0.24
    },
    rules: [
      {
        id: "overtake",
        label: "超车/反超",
        when: {
          transcriptAny: ["overtake", "pass", "超车", "反超"],
          sceneChange: true
        },
        score: 0.84
      }
    ]
  }),
  makeGenreProfile({
    id: "genre.rpg.default",
    name: "RPG/MMO 通用高光",
    genre: "rpg",
    priority: 85,
    titleKeywords: ["rpg", "mmo", "elden ring", "genshin", "boss", "角色扮演"],
    ocrKeywords: ["boss", "rare", "legendary", "quest complete"],
    transcriptKeywords: ["boss", "build", "loot", "quest", "稀有", "掉落"],
    highlightDefinition: "A highlight is a boss fight victory, rare item drop, key quest completion, or pivotal story moment. Each clip captures a complete encounter arc lasting 30-120 seconds.",
    rules: [
      {
        id: "boss-moment",
        label: "Boss / 关键战斗",
        when: {
          transcriptAny: ["boss", "phase", "击败", "boss战"],
          audioPeak: true
        },
        score: 0.86
      }
    ]
  }),
  makeGenreProfile({
    id: "genre.horror.default",
    name: "恐怖/反应游戏通用高光",
    genre: "horror",
    priority: 85,
    titleKeywords: ["horror", "scary", "resident evil", "恐怖", "惊吓"],
    ocrKeywords: ["danger", "run", "hide"],
    transcriptKeywords: ["screamed", "scared", "jump scare", "吓", "卧槽"],
    highlightDefinition: "A highlight is a jump scare, intense chase, or the player's peak fear/surprise reaction. Each clip captures the moment of shock and its immediate aftermath, lasting 15-60 seconds.",
    signals: {
      emotion: 0.35,
      audioPeak: 0.32,
      silenceBreak: 0.25
    },
    rules: [
      {
        id: "jump-scare",
        label: "惊吓/强反应",
        when: {
          emotionAny: ["fear", "surprise"],
          audioPeak: true,
          silenceBreak: true
        },
        score: 0.9
      }
    ]
  }),
  makeGenreProfile({
    id: "genre.sandbox.default",
    name: "沙盒/整活游戏通用高光",
    genre: "sandbox",
    priority: 80,
    titleKeywords: ["minecraft", "roblox", "sandbox", "build", "沙盒", "整活"],
    ocrKeywords: ["crafted", "achievement", "survival"],
    transcriptKeywords: ["build", "survive", "trap", "challenge", "建造", "挑战"],
    highlightDefinition: "A highlight is a creative build completion, elaborate trap, or challenge achievement. Each clip shows the payoff moment and its immediate reaction, lasting 20-60 seconds.",
    rules: [
      {
        id: "creative-build",
        label: "建造/整活成果",
        when: {
          transcriptAny: ["build", "built", "challenge", "建造", "完成"],
          sceneChange: true
        },
        score: 0.82
      }
    ]
  }),
  makeGenreProfile({
    id: "genre.survival.default",
    name: "生存/经营游戏通用高光",
    genre: "survival",
    priority: 88,
    titleKeywords: ["ark", "survival evolved", "bellwright", "above the snow", "valheim", "rust", "生存", "颂钟", "方舟"],
    ocrKeywords: ["tamed", "boss defeated", "raid", "siege", "blizzard", "starved"],
    transcriptKeywords: ["tame", "tamed", "raid", "siege", "defend", "survive", "starve", "blizzard", "boss", "died", "escape", "危机", "驯服", "突袭", "攻城", "守卫", "过冬", "暴雪", "招募", "建村", "逃脱"],
    highlightDefinition: "A highlight in this survival/management game is a dramatic survival crisis, successful creature taming, base siege or defense, boss encounter, near-death escape, or satisfying achievement like completing a village. Focus on moments of high tension, unexpected danger, or meaningful accomplishment. Each clip should capture a complete dramatic arc lasting 30-120 seconds.",
    signals: {
      transcript: 0.28,
      audioPeak: 0.22,
      sceneChange: 0.18
    },
    rules: [
      {
        id: "tame-event",
        label: "驯服生物",
        when: {
          transcriptAny: ["tame", "tamed", "驯服", "驯化"]
        },
        score: 0.85
      },
      {
        id: "raid-siege",
        label: "突袭/攻城",
        when: {
          transcriptAny: ["raid", "siege", "attack", "defend", "突袭", "攻城", "守卫"],
          audioPeak: true
        },
        score: 0.92
      },
      {
        id: "survival-crisis",
        label: "生存危机",
        when: {
          transcriptAny: ["starve", "blizzard", "freeze", "died", "escape", "暴雪", "饥饿", "死亡", "逃脱", "危机"],
          audioPeak: true
        },
        score: 0.88
      },
      {
        id: "boss-kill",
        label: "Boss战",
        when: {
          transcriptAny: ["boss", "boss战", "击败"],
          sceneChange: true
        },
        score: 0.9
      }
    ]
  }),
  makeGenreProfile({
    id: "genre.game.default",
    name: "通用游戏高光",
    genre: "game",
    priority: 10,
    titleKeywords: ["game", "gaming", "playthrough", "gameplay", "游戏"],
    ocrKeywords: ["victory", "defeat", "level", "score"],
    transcriptKeywords: ["win", "lost", "finally", "challenge", "赢了", "输了", "关键"],
    highlightDefinition: "A highlight is a memorable gameplay moment: victory, defeat, discovery, clutch play, or intense action. Each clip should feel self-contained and rewarding to watch in isolation, lasting 20-90 seconds.",
    rules: [
      {
        id: "generic-game-impact",
        label: "游戏关键时刻",
        when: {
          audioPeak: true,
          sceneChange: true
        },
        score: 0.72
      }
    ]
  }),
  {
    id: "video.generic.default",
    name: "通用视频高光",
    scope: "global",
    priority: 0,
    classificationHints: {
      minConfidence: 0.5
    },
    signals: BASE_SIGNALS,
    aiRefine: {
      ...DEFAULT_AI_REFINE,
      tasks: [...DEFAULT_AI_REFINE.tasks]
    },
    rules: [
      {
        id: "generic-impact",
        label: "通用高信息片段",
        when: {
          transcriptAny: ["important", "key", "result", "关键", "结果", "总结"]
        },
        score: 0.65
      }
    ],
    output: {
      ...DEFAULT_OUTPUT,
      targetCount: 5
    },
    highlightDefinition: "A highlight is a key insight, demonstration, or emotionally engaging moment that a viewer would want to rewatch or share. Each clip should feel complete and meaningful on its own, lasting 30-120 seconds."
  }
];
