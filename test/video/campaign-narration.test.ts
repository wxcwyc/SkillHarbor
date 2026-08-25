import { describe, expect, test, vi } from "vitest";

import {
  buildDeterministicNarration,
  campaignNarrationCta,
  campaignNarrationOperatingContext,
  generateCampaignNarration,
  alignFullNarrationToCandidates,
  narrationCharacterBudget,
  narrationCharacterRange,
  validateCampaignNarration,
} from "../../src/video/campaign/narration";
import type { CreativeBrief } from "../../src/video/brief/types";
import type { CampaignCandidate } from "../../src/video/candidates/types";
import type { VideoPortrait } from "../../src/video/portrait/types";
import type { VideoSource } from "../../src/video/types";

function fixture() {
  const candidates = [
    {
      id: "candidate_1",
      jobId: "job_1",
      creativeBriefId: "brief_1",
      creativeBriefVersion: 1,
      sourceAssetId: "asset_1",
      videoPortraitId: "portrait_1",
      videoPortraitVersion: 1,
      portraitSliceId: "slice_1",
      portraitTimelineUnitIds: ["unit_1"],
      evidenceIds: ["evidence_1"],
      startMs: 0,
      endMs: 6_000,
      role: "hook",
      title: "角色走上木制坡道，接近大型木制装置",
      reason: "建立探索起点和中世纪据点环境",
      objectiveScore: 0.72,
      valueScores: [],
      riskScore: 0.1,
      riskFlags: [],
      integrityConstraints: [],
      status: "active",
      createdAt: "2026-07-27T00:00:00.000Z",
    },
    {
      id: "candidate_2",
      jobId: "job_1",
      creativeBriefId: "brief_1",
      creativeBriefVersion: 1,
      sourceAssetId: "asset_1",
      videoPortraitId: "portrait_1",
      videoPortraitVersion: 1,
      portraitSliceId: "slice_2",
      portraitTimelineUnitIds: ["unit_2"],
      evidenceIds: ["evidence_2"],
      startMs: 44_000,
      endMs: 56_000,
      role: "action",
      title: "角色沿石板路奔跑并接近山坡建筑",
      reason: "展示路线推进和城堡外部空间",
      objectiveScore: 0.78,
      valueScores: [],
      riskScore: 0.1,
      riskFlags: [],
      integrityConstraints: [],
      status: "active",
      createdAt: "2026-07-27T00:00:00.000Z",
    },
    {
      id: "candidate_3",
      jobId: "job_1",
      creativeBriefId: "brief_1",
      creativeBriefVersion: 1,
      sourceAssetId: "asset_1",
      videoPortraitId: "portrait_1",
      videoPortraitVersion: 1,
      portraitSliceId: "slice_3",
      portraitTimelineUnitIds: ["unit_3"],
      evidenceIds: ["evidence_3"],
      startMs: 296_000,
      endMs: 306_000,
      role: "payoff",
      title: "角色登上瞭望台并转向塔楼内侧",
      reason: "以高处观察和空间转换形成探索收束",
      objectiveScore: 0.81,
      valueScores: [],
      riskScore: 0.1,
      riskFlags: [],
      integrityConstraints: [],
      status: "active",
      createdAt: "2026-07-27T00:00:00.000Z",
    },
  ] satisfies CampaignCandidate[];

  const portrait = {
    id: "portrait_1",
    summary: "一段以第三人称视角呈现的中世纪游戏探索视频，重点展示城堡、栈道与瞭望台之间的路线推进。",
    contentIdentity: {
      contentType: "game",
      entityName: "颂钟长鸣",
      entityType: "game",
      confidence: 0.9,
    },
    operationalAssessment: {
      suitableUses: ["游戏世界观与环境展示", "探索氛围混剪"],
      unsuitableUses: ["战斗高光", "任务完成证明"],
    },
    integrityConstraints: ["不得把探索移动包装成战斗或任务完成"],
    risks: [],
  } as unknown as VideoPortrait;

  const brief = {
    id: "brief_1",
    objective: "growth",
    audience: "关注中世纪游戏与世界探索的玩家",
    targetPlatforms: ["douyin"],
    tone: "有代入感、简洁、可信",
    cta: "想看更多实机探索，继续关注",
    forbiddenExpressions: [],
    requiredExpressions: [],
  } as unknown as CreativeBrief;

  return { candidates, portrait, brief };
}

describe("campaign narration", () => {
  test("keeps every platform strategy focused on content value instead of visual progression", () => {
    const { portrait, brief } = fixture();
    const sources: VideoSource[] = [
      "douyin", "tiktok", "xiaohongshu", "youtube", "bilibili", "direct", "local", "unknown",
    ];

    for (const source of sources) {
      const context = campaignNarrationOperatingContext(portrait, brief, source);
      expect(context.operationStrategy).not.toMatch(/画面变化|可验证画面|用画面/);
    }
  });

  test("normalizes the legacy evidence-oriented tone into an audience-facing style", () => {
    const { portrait, brief } = fixture();
    const context = campaignNarrationOperatingContext(
      portrait,
      { ...brief, tone: "清晰、紧凑、基于视频证据" },
      "douyin",
    );

    expect(context.tone).toBe("自然、紧凑、有信息量");
  });

  test("builds an English operating context and validates English narration", () => {
    const { candidates, portrait, brief } = fixture();
    const context = campaignNarrationOperatingContext(portrait, brief, "douyin", "en-US");
    const narration = [
      { candidateId: candidates[0]!.id, text: "Bellwright combines medieval survival with settlement building." },
      { candidateId: candidates[1]!.id, text: "Exploration connects the roads, towns, and outposts you will develop." },
      { candidateId: candidates[2]!.id, text: `The world is built for a rebellion that grows over time. ${context.cta}` },
    ];

    expect(context.outputLanguage).toBe("English");
    expect(context.cta).toMatch(/^Follow/);
    expect(validateCampaignNarration({
      narration,
      candidates,
      portrait,
      brief,
      targetPlatform: "douyin",
      outputLanguage: "en-US",
    })).toEqual({ ok: true });
  });

  test("uses a user-confirmed channel strategy instead of the platform default", () => {
    const { portrait, brief } = fixture();
    const context = campaignNarrationOperatingContext(
      portrait,
      { ...brief, operationStrategy: "先解释生存玩法价值，再自然引导讨论。" },
      "douyin",
    );

    expect(context.operationStrategy).toBe("先解释生存玩法价值，再自然引导讨论。");
  });

  test.each([
    ["douyin", "关注我"],
    ["xiaohongshu", "关注我"],
    ["bilibili", "关注并追更"],
    ["youtube", "订阅频道"],
    ["shipinhao", "关注我"],
  ] as const)("uses the platform action for a growth CTA on %s", (source, action) => {
    const { portrait, brief } = fixture();
    const context = campaignNarrationOperatingContext(
      portrait,
      { ...brief, targetPlatforms: [source], cta: "引导继续关注相关内容" },
      source,
    );

    expect(context.cta).toContain(action);
  });

  test("uses the current output platform instead of the brief's first platform", () => {
    const { portrait, brief } = fixture();
    const multiPlatformBrief = {
      ...brief,
      targetPlatforms: ["bilibili", "youtube"] as VideoSource[],
      cta: "引导继续关注相关内容",
    };

    expect(campaignNarrationCta(portrait, multiPlatformBrief, "youtube")).toContain("订阅频道");
  });

  test("rejects an opening that drops the subject and uses compressed game jargon", () => {
    const { candidates, portrait, brief } = fixture();
    const narration = candidates.map((candidate, index) => ({
      candidateId: candidate.id,
      text: index === 0
        ? "喜欢逛中世纪世界的，这作值得看。"
        : index === candidates.length - 1
          ? `它还有更多值得了解的玩法。${brief.cta}`
          : "它把探索、建设和据点经营放进了同一个开放世界。",
    }));

    expect(validateCampaignNarration({
      narration,
      candidates,
      portrait,
      brief,
    })).toMatchObject({
      ok: false,
      errors: expect.arrayContaining([
        expect.objectContaining({ code: "GENERIC_HOOK", message: expect.stringContaining("必要主语") }),
      ]),
    });
  });

  test("builds concise content-specific Chinese fallback copy without internal strategy jargon", () => {
    const { candidates, portrait, brief } = fixture();
    const narration = buildDeterministicNarration({
      candidates,
      portrait,
      brief,
      angle: "探索氛围",
      targetPlatform: "douyin",
    });
    const script = narration.map((item) => item.text).join("");

    expect(narration.map((item) => item.candidateId)).toEqual(candidates.map((item) => item.id));
    expect(script).toContain("颂钟长鸣");
    expect(script).toContain("想看更多实机探索，继续关注");
    expect(script).not.toContain("…");
    expect(script).not.toContain("没有硬凑高光");
    expect(script).not.toMatch(/关键价值|完成承接|自然承接|价值推进|支撑表达|眼前变化/);
    narration.forEach((item, index) => {
      const durationSeconds = (candidates[index]!.endMs - candidates[index]!.startMs) / 1_000;
      expect([...item.text.replace(/[，。！？；：“”《》]/g, "")].length).toBeLessThanOrEqual(
        Math.max(16, Math.floor(durationSeconds * 6)),
      );
    });
  });

  test("rejects generic, overlong, title-repeating, and unsupported result narration", () => {
    const { candidates, portrait, brief } = fixture();
    const selected = candidates.slice(0, 2);

    expect(validateCampaignNarration({
      narration: selected.map((candidate) => ({
        candidateId: candidate.id,
        text: "接下来继续推进关键价值与情绪，让前后内容自然承接。",
      })),
      candidates: selected,
      portrait,
      brief,
    })).toMatchObject({ ok: false });

    expect(validateCampaignNarration({
      narration: selected.map((candidate) => ({ candidateId: candidate.id, text: candidate.title })),
      candidates: selected,
      portrait,
      brief,
    })).toMatchObject({ ok: false });

    expect(validateCampaignNarration({
      narration: [
        { candidateId: selected[0]!.id, text: "这段已经证明任务顺利完成并取得最终胜利。" },
        { candidateId: selected[1]!.id, text: "想看更多实机探索，继续关注。" },
      ],
      candidates: selected,
      portrait,
      brief,
    })).toMatchObject({ ok: false });

    expect(validateCampaignNarration({
      narration: [
        { candidateId: selected[0]!.id, text: "这段重点展示游戏世界观与环境变化。" },
        { candidateId: selected[1]!.id, text: "游戏世界观与环境变化让路线更有层次。想看更多实机探索，继续关注。" },
      ],
      candidates: selected,
      portrait,
      brief,
    })).toMatchObject({ ok: false });
  });

  test("rejects editorial-room phrasing that sounds unnatural in audience-facing narration", () => {
    const { candidates, portrait, brief } = fixture();

    expect(validateCampaignNarration({
      narration: [
        { candidateId: candidates[0]!.id, text: "木制坡道先用高低差把入口立住。" },
        { candidateId: candidates[1]!.id, text: "石拱和木栈道把空间收紧，路线慢慢有了方向感。" },
        { candidateId: candidates[2]!.id, text: "看点是地方怎么被走明白。想看更多实机探索，继续关注。" },
      ],
      candidates,
      portrait,
      brief,
    })).toMatchObject({
      ok: false,
      reasons: expect.arrayContaining([
        expect.stringContaining("编辑室表达"),
      ]),
    });
  });

  test("turns a generic follow instruction into a natural entity-specific CTA", () => {
    const { portrait, brief } = fixture();
    const genericBrief = { ...brief, cta: "引导继续关注相关内容" };

    expect(campaignNarrationCta(portrait, genericBrief)).toBe("关注我，继续看更多《颂钟长鸣》内容");
    expect(
      [...campaignNarrationCta(portrait, genericBrief).replace(/[，。！？；：“”《》]/g, "")].length,
    ).toBeLessThanOrEqual(narrationCharacterBudget({ startMs: 0, endMs: 4_000 }));
  });

  test("precomputes an explicit voiceover character range for every clip", () => {
    expect(narrationCharacterRange({ startMs: 0, endMs: 6_000 })).toEqual({
      minimumVoiceoverChars: 13,
      maximumVoiceoverChars: 26,
    });
  });

  test("caps Chinese narration using the measured TTS-compatible rate", () => {
    expect(narrationCharacterBudget({ startMs: 0, endMs: 22_080 })).toBe(97);
    expect(narrationCharacterBudget({ startMs: 0, endMs: 19_800 })).toBe(87);
  });

  test("aligns one complete narration to clip timings without creating independent scripts", () => {
    const { candidates } = fixture();
    const fullNarration = "这段探索没有刻意追求大战场面，但角色穿过城堡内外时，环境会自然地慢慢展开。喜欢这种中世纪探索氛围的，可以继续关注。";

    const aligned = alignFullNarrationToCandidates(fullNarration, candidates);

    expect(aligned.map((item) => item.candidateId)).toEqual(candidates.map((item) => item.id));
    expect(aligned.map((item) => item.text).join("")).toBe(fullNarration);
    expect(aligned.every((item) => item.text.length > 0)).toBe(true);
  });

  test("aligns English narration on word boundaries", () => {
    const { candidates } = fixture();
    const fullNarration = "Bellwright combines medieval survival with settlement building. Exploration connects every road and outpost. Follow for more videos like this.";

    const aligned = alignFullNarrationToCandidates(fullNarration, candidates);

    expect(aligned.map((item) => item.text).join("")).toBe(fullNarration);
    expect(aligned.slice(0, -1).every((item, index) => (
      !/[A-Za-z]$/.test(item.text) || !/^[A-Za-z]/.test(aligned[index + 1]!.text)
    ))).toBe(true);
  });

  test("validates complete English narration with a spoken-word budget", () => {
    const { candidates, portrait, brief } = fixture();
    const fullNarration = `${Array.from({ length: 90 }, () => "exploration").join(" ")} Follow for more videos like this.`;
    const narration = alignFullNarrationToCandidates(fullNarration, candidates);

    expect(validateCampaignNarration({
      narration,
      fullNarration,
      candidates,
      portrait,
      brief,
      targetPlatform: "douyin",
      outputLanguage: "en-US",
    })).toMatchObject({
      ok: false,
      errors: expect.arrayContaining([
        expect.objectContaining({
          code: "VOICEOVER_LENGTH_INVALID",
          message: expect.stringContaining("英文单词"),
        }),
      ]),
    });
  });

  test("accepts a natural 54-word English narration for a 19-second composition", () => {
    const { candidates, portrait, brief } = fixture();
    const timedCandidates = candidates.map((candidate, index) => {
      const durations = [3_895, 3_983, 11_500];
      return { ...candidate, startMs: 0, endMs: durations[index]! };
    });
    const fullNarration = "Bellwright combines medieval survival, settlement building, exploration, recruitment, and rebellion in one evolving world. These quiet journeys show the scale connecting roads, towns, towers, and future outposts without pretending combat happened here. Players who enjoy long-term progression can follow how travel supports the larger struggle against the Crown. Follow for more videos like this.";
    const narration = alignFullNarrationToCandidates(fullNarration, timedCandidates);

    expect(validateCampaignNarration({
      narration,
      fullNarration,
      candidates: timedCandidates,
      portrait,
      brief,
      targetPlatform: "douyin",
      outputLanguage: "en-US",
    })).toEqual({ ok: true });
  });

  test("does not treat aligned parts of one complete narration as independent duplicate scripts", () => {
    const { candidates, portrait, brief } = fixture();
    const narration = [
      { candidateId: candidates[0]!.id, text: "Bellwright survival building creates a connected medieval world." },
      { candidateId: candidates[1]!.id, text: "Bellwright survival building creates a connected medieval world through roads and settlements." },
      { candidateId: candidates[2]!.id, text: "Bellwright survival building creates a connected medieval world. Follow for more videos like this." },
    ];
    const fullNarration = narration.map((item) => item.text).join(" ");

    expect(validateCampaignNarration({
      narration,
      fullNarration,
      candidates,
      portrait,
      brief,
      targetPlatform: "douyin",
      outputLanguage: "en-US",
    })).toEqual({ ok: true });
  });

  test("accepts one complete narration and returns timed subtitle cues", async () => {
    const { candidates, portrait, brief } = fixture();
    const fullNarration = "《颂钟长鸣》这段探索没有刻意追求大战场面，角色从木坡走进城堡区，再穿过室内外平台，整个城镇会随着脚步慢慢展开。想看更多实机探索，继续关注。";
    const write = vi.fn().mockResolvedValue({ fullNarration, narration: null });

    const result = await generateCampaignNarration({
      candidates,
      portrait,
      brief,
      angle: "探索氛围",
      targetPlatform: "douyin",
    }, write);

    expect(result.mode).toBe("llm");
    expect(result.fullNarration).toBe(fullNarration);
    expect(result.narration.map((item) => item.text).join("")).toBe(fullNarration);
    expect(result.narration).toHaveLength(candidates.length);
  });

  test("returns stable validation codes while preserving readable reasons", () => {
    const { candidates, portrait, brief } = fixture();
    const result = validateCampaignNarration({
      narration: [
        { candidateId: "wrong_candidate", text: "这里可以看到角色继续移动。" },
        { candidateId: candidates[1]!.id, text: "这里可以看到角色继续移动。" },
        { candidateId: candidates[2]!.id, text: "这里可以看到角色继续移动。" },
      ],
      candidates,
      portrait,
      brief,
    });

    expect(result).toMatchObject({
      ok: false,
      reasons: expect.arrayContaining([
        expect.stringContaining("没有对应当前片段"),
        expect.stringContaining("行动引导"),
      ]),
      errors: expect.arrayContaining([
        expect.objectContaining({ code: "SEGMENT_ORDER_MISMATCH", segmentId: "wrong_candidate" }),
        expect.objectContaining({ code: "CTA_MISSING" }),
        expect.objectContaining({ code: "SHOT_BY_SHOT_DESCRIPTION" }),
      ]),
    });
  });

  test("retries once with validation feedback before accepting narration", async () => {
    const { candidates, portrait, brief } = fixture();
    const rejectedNarration = candidates.map((candidate) => ({
      candidateId: candidate.id,
      text: "继续推进关键价值与情绪，让前后内容自然承接。",
    }));
    const rejectedParsedResponse = { narration: rejectedNarration };
    const write = vi.fn()
      .mockResolvedValueOnce({
        narration: rejectedNarration,
        rawResponse: "{\"narration\":\"rejected\"}",
        parsedResponse: rejectedParsedResponse,
      })
      .mockResolvedValueOnce([
        { candidateId: candidates[0]!.id, text: "《颂钟长鸣》的探索感，从角色踏入木制坡道和据点开始。" },
        { candidateId: candidates[1]!.id, text: "石板路贴着城墙向前延伸，沿途距离变化让探索范围更清楚。" },
        { candidateId: candidates[2]!.id, text: "登上瞭望台回看城镇，路线在高处完成收束。想看更多实机探索，继续关注。" },
      ]);

    const result = await generateCampaignNarration({
      candidates,
      portrait,
      brief,
      angle: "探索氛围",
      targetPlatform: "douyin",
    }, write);

    expect(write).toHaveBeenCalledTimes(2);
    expect(write.mock.calls[1]![0].correctionReasons.length).toBeGreaterThan(0);
    expect(write.mock.calls[1]![0].previousOutput).toEqual(rejectedNarration);
    expect(write.mock.calls[1]![0].previousRawResponse).toBe("{\"narration\":\"rejected\"}");
    expect(write.mock.calls[1]![0].previousParsedResponse).toEqual(rejectedParsedResponse);
    expect(write.mock.calls[1]![0].validationErrors).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: expect.any(String) }),
    ]));
    expect(write.mock.calls[0]![0].clipBudgets[0]).toMatchObject({
      minimumVoiceoverChars: 13,
      maximumVoiceoverChars: 26,
    });
    expect(result.mode).toBe("llm");
    expect(result.narration.at(-1)?.text).toContain(brief.cta);
  });

  test("does not disguise configured-writer failure as deterministic narration", async () => {
    const { candidates, portrait, brief } = fixture();
    const write = vi.fn().mockResolvedValue(null);

    const result = await generateCampaignNarration({
      candidates,
      portrait,
      brief,
      angle: "探索氛围",
      targetPlatform: "douyin",
    }, write);

    expect(write).toHaveBeenCalledTimes(3);
    expect(result).toMatchObject({
      narration: [],
      mode: "failed",
      degradedReason: "llm_narration_validation_failed",
      attemptCount: 3,
      validationErrors: expect.arrayContaining([
        expect.objectContaining({ code: "SCHEMA_INVALID" }),
      ]),
    });
  });

  test("asks the LLM to rewrite overlong copy instead of truncating it into an incomplete sentence", async () => {
    const { candidates, portrait, brief } = fixture();
    const write = vi.fn()
      .mockResolvedValueOnce([
        {
          candidateId: candidates[0]!.id,
          text: "木制坡道从草地一直伸进高大的攻城装置，角色越往里走，梁柱越压近镜头，这个短暂入口已经把中世纪据点的重量和第一次踏入未知区域的期待同时立了起来。",
        },
        {
          candidateId: candidates[1]!.id,
          text: "沿着石板路向城墙推进，路面、山坡和建筑的距离变化，让这片区域真正有了可探索的尺度。",
        },
        {
          candidateId: candidates[2]!.id,
          text: "登上瞭望台再转向中央火盆，这次探索终于有了一个安静但完整的停点。想看更多实机探索，继续关注。",
        },
      ])
      .mockResolvedValueOnce([
        { candidateId: candidates[0]!.id, text: "木制坡道通向攻城装置，先把据点的厚重感立住。" },
        { candidateId: candidates[1]!.id, text: "石板路贴着城墙延伸，几步路就交代了这片区域的尺度。" },
        { candidateId: candidates[2]!.id, text: "瞭望台转入火盆平台，探索在高处停住。想看更多实机探索，继续关注。" },
      ]);

    const result = await generateCampaignNarration({
      candidates,
      portrait,
      brief,
      angle: "探索氛围",
      targetPlatform: "douyin",
    }, write);

    expect(write).toHaveBeenCalledTimes(2);
    expect(write.mock.calls[1]![0].correctionReasons[0]).toMatch(/^第 1 段允许 13-26 字，实际 \d+ 字$/);
    expect(result.mode).toBe("llm");
    expect(result.narration[0]!.text).toContain("木制坡道");
    expect(result.narration[0]!.text).not.toContain("这个短暂入口已经把中世纪据点");
    expect(result.narration.at(-1)!.text).toContain(brief.cta);
    result.narration.forEach((item, index) => {
      expect([...item.text.replace(/[，。！？；：“”《》]/g, "")].length).toBeLessThanOrEqual(
        narrationCharacterBudget(candidates[index]!),
      );
    });
  });

  test("locks valid segments while retrying only the rejected segment", async () => {
    const { candidates, portrait, brief } = fixture();
    const acceptedFirst = "《颂钟长鸣》的路线设计，会用地形变化持续引导玩家。";
    const acceptedLast = "登上瞭望台回看城镇，探索路线在高处收束。想看更多实机探索，继续关注。";
    const write = vi.fn()
      .mockResolvedValueOnce([
        { candidateId: candidates[0]!.id, text: acceptedFirst },
        {
          candidateId: candidates[1]!.id,
          text: "沿着石板路一直向前推进，山坡、城墙和建筑距离不断变化，让这片中世纪区域的探索尺度、路线方向和空间关系都变得非常清楚。角色继续贴着道路前进，远处建筑和近处地形又不断改变距离，整条路线的层次、边界和前进方向也被完整交代出来。",
        },
        { candidateId: candidates[2]!.id, text: acceptedLast },
      ])
      .mockResolvedValueOnce([
        { candidateId: candidates[0]!.id, text: "这是一句不应该覆盖已通过开场的新文案。" },
        { candidateId: candidates[1]!.id, text: "石板路贴着城墙延伸，沿途距离变化让探索范围更清楚。" },
        { candidateId: candidates[2]!.id, text: "这是一句不应该覆盖已通过结尾的新文案。想看更多实机探索，继续关注。" },
      ]);

    const result = await generateCampaignNarration({
      candidates,
      portrait,
      brief,
      angle: "探索氛围",
      targetPlatform: "douyin",
    }, write);

    expect(write).toHaveBeenCalledTimes(2);
    expect(result.mode).toBe("llm");
    expect(result.narration[0]!.text).toBe(acceptedFirst);
    expect(result.narration[1]!.text).toContain("石板路贴着城墙");
    expect(result.narration[2]!.text).toBe(acceptedLast);
  });
});
