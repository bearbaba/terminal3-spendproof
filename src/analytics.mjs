// Traction analytics for the grant's 80% criterion.
//
// Honesty rules baked into the data model:
// - DIDs are SHA-256 hashed before storage; raw DIDs never touch disk.
// - Demo/preset clicks are counted separately and NEVER as users.
// - "uniqueDids" only grows from real review calls carrying a DID.
// - Local-mirror runs and live T3 (TEE) runs are reported separately, so the
//   submission dashboard can never silently pass local traffic off as
//   credit-consuming T3 traction.

import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";

export const hashDid = (did) => createHash("sha256").update(String(did), "utf8").digest("hex");

export class Analytics {
  constructor(filePath = null) {
    this.filePath = filePath;
    this.data = {
      reviews: 0,
      demoClicks: 0,
      byMode: { "local-mirror": 0, "t3-live": 0 },
      decisions: { ALLOW: 0, REVIEW: 0, BLOCK: 0 },
      uniqueDidHashes: [],
      perDay: {},
      firstReviewAt: null,
      lastReviewAt: null,
    };
    if (filePath) {
      try {
        this.data = { ...this.data, ...JSON.parse(readFileSync(filePath, "utf8")) };
      } catch {
        /* fresh store */
      }
    }
    this.didSet = new Set(this.data.uniqueDidHashes);
  }

  recordReview({ did, decision, mode, at = new Date() }) {
    const day = at.toISOString().slice(0, 10);
    this.data.reviews += 1;
    if (mode in this.data.byMode) this.data.byMode[mode] += 1;
    if (decision in this.data.decisions) this.data.decisions[decision] += 1;
    if (did) this.didSet.add(hashDid(did));
    this.data.perDay[day] = (this.data.perDay[day] ?? 0) + 1;
    this.data.firstReviewAt ??= at.toISOString();
    this.data.lastReviewAt = at.toISOString();
    this.save();
  }

  recordDemoClick() {
    this.data.demoClicks += 1;
    this.save();
  }

  summary() {
    return {
      reviews: this.data.reviews,
      uniqueDids: this.didSet.size,
      demoClicksNotUsers: this.data.demoClicks,
      byMode: this.data.byMode,
      decisions: this.data.decisions,
      perDay: this.data.perDay,
      firstReviewAt: this.data.firstReviewAt,
      lastReviewAt: this.data.lastReviewAt,
      note: "DIDs stored only as SHA-256 hashes. Demo clicks are not users. Local-mirror runs consume no T3 credits and are reported separately from t3-live runs.",
    };
  }

  save() {
    if (!this.filePath) return;
    this.data.uniqueDidHashes = [...this.didSet];
    mkdirSync(dirname(this.filePath), { recursive: true });
    writeFileSync(this.filePath, JSON.stringify(this.data, null, 2));
  }
}
