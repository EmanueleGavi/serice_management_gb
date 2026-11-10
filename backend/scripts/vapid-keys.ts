/** `npm run vapid-keys`: prints a new VAPID key pair for VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY. */
import webpush from "web-push";

const { publicKey, privateKey } = webpush.generateVAPIDKeys();
console.log(`VAPID_PUBLIC_KEY=${publicKey}\nVAPID_PRIVATE_KEY=${privateKey}`);
