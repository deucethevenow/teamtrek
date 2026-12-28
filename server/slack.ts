import crypto from 'crypto';

export type Block = Record<string, any>;
export interface SlackClient {
  /** `text` is what shows in phone notifications. Returns false if Slack did not accept the message. */
  post(text: string, blocks: Block[]): Promise<boolean>;
}

export const createSlackClient = (token = process.env.SLACK_BOT_TOKEN, channel = process.env.SLACK_CHANNEL_ID): SlackClient => ({
  async post(text, blocks) {
    if (!token || !channel) {
      console.log(`[slack off] ${text}`);
      return false;
    }
    try {
      const res = await fetch('https://slack.com/api/chat.postMessage', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=utf-8', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ channel, text, blocks, unfurl_links: false }),
        signal: AbortSignal.timeout(10000),
      });
      const body: any = await res.json();
      if (!body.ok) console.error(`Slack rejected "${text}": ${body.error}`, body.response_metadata ?? '');
      return !!body.ok;
    } catch (err) {
      console.error(`Slack request failed for "${text}":`, err);
      return false;
    }
  },
});

/** https://api.slack.com/authentication/verifying-requests-from-slack */
export const verifySlackSignature = (secret: string, rawBody: string, timestamp?: string, signature?: string, nowMs = Date.now()) => {
  if (!timestamp || !signature || Math.abs(nowMs / 1000 - Number(timestamp)) > 300) return false;
  const expected = 'v0=' + crypto.createHmac('sha256', secret).update(`v0:${timestamp}:${rawBody}`).digest('hex');
  const a = Buffer.from(expected), b = Buffer.from(signature);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

/** Stops typed text from turning into @channel pings or links. */
export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
