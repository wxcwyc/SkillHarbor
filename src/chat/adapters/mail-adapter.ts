export type MailDraft = {
  subject: string;
  body: string;
};

export type MailAdapter = {
  draftReply: (input: {
    message: string;
    tone?: string;
  }) => Promise<MailDraft>;
  sendDraft: (draft: MailDraft) => Promise<{
    messageId: string;
  }>;
};

export async function createMailReplyDraft(input: {
  message: string;
  tone?: string;
  adapter: MailAdapter;
}) {
  return input.adapter.draftReply({
    message: input.message,
    tone: input.tone
  });
}

export async function sendMailDraft(input: {
  draft: MailDraft;
  adapter: MailAdapter;
}) {
  return input.adapter.sendDraft(input.draft);
}
