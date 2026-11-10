import webpush from "web-push";
import type { Repo } from "./db/repo.js";

export interface PushPayload {
  title: string;
  body: string;
  /** Path opened by the service worker when the notification is tapped. */
  url: string;
  tag?: string;
}

export interface PushSender {
  readonly publicKey: string | null;
  /** Sends to every subscription of the user; returns how many deliveries succeeded. */
  sendToUser(userId: number, payload: PushPayload): Promise<number>;
}

/** Web Push (VAPID) used by the PWA on iOS 16.4+ and by desktop browsers. */
export class WebPushSender implements PushSender {
  constructor(
    private readonly repo: Repo,
    readonly publicKey: string,
    privateKey: string,
    subject: string,
  ) {
    webpush.setVapidDetails(subject, publicKey, privateKey);
  }

  async sendToUser(userId: number, payload: PushPayload): Promise<number> {
    let delivered = 0;
    for (const sub of await this.repo.pushSubscriptions(userId)) {
      try {
        await webpush.sendNotification(sub, JSON.stringify(payload), { TTL: 6 * 3600, urgency: "normal" });
        delivered++;
      } catch (e) {
        const status = (e as { statusCode?: number }).statusCode;
        // 404/410: the browser removed the subscription (app uninstalled, permission revoked).
        if (status === 404 || status === 410) await this.repo.deletePushSubscription(sub.endpoint);
        else console.error(`Web push to user ${userId} failed:`, (e as Error).message);
      }
    }
    return delivered;
  }
}

/** Used when VAPID keys are not configured. */
export class NoPush implements PushSender {
  readonly publicKey = null;
  async sendToUser(): Promise<number> {
    return 0;
  }
}
