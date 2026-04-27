import { describe, expect, test, vi } from "vitest";

import { createMailReplyDraft, sendMailDraft } from "../../src/chat/adapters/mail-adapter";

describe("mail adapter", () => {
  test("builds a mail reply draft before any send action", async () => {
    const adapter = {
      draftReply: vi.fn(async (_input: { message: string; tone?: string }) => ({
        subject: "Re: 项目进度",
        body: "你好，已收到。我会在明天下午前给你完整回复。"
      })),
      sendDraft: vi.fn(async (_draft: { subject: string; body: string }) => ({
        messageId: "msg_123"
      }))
    };

    const draft = await createMailReplyDraft({
      message: "帮我回复这封邮件，告诉对方我明天下午前给完整回复",
      tone: "formal",
      adapter
    });

    expect(adapter.draftReply).toHaveBeenCalled();
    expect(draft.subject).toContain("Re:");
    expect(draft.body).toContain("明天下午");
    expect(adapter.sendDraft).not.toHaveBeenCalled();
  });

  test("sends a prepared draft only after explicit confirmation", async () => {
    const adapter = {
      draftReply: vi.fn(async () => ({
        subject: "unused",
        body: "unused"
      })),
      sendDraft: vi.fn(async (draft: { subject: string; body: string }) => ({
        messageId: `sent:${draft.subject}`
      }))
    };

    const result = await sendMailDraft({
      draft: {
        subject: "Re: 项目进度",
        body: "你好，已收到。"
      },
      adapter
    });

    expect(adapter.sendDraft).toHaveBeenCalledWith({
      subject: "Re: 项目进度",
      body: "你好，已收到。"
    });
    expect(result.messageId).toBe("sent:Re: 项目进度");
  });
});
