import { MongoClient } from "mongodb";

import type { LeaderboardSnapshot } from "./types";

const DEFAULT_MONGO_URI = "mongodb://172.16.70.44:27017";
const DEFAULT_DB_NAME = "skillharbor";
const COLLECTION_NAME = "leaderboard_snapshots";

let clientPromise: Promise<MongoClient> | null = null;

function resolveMongoUri() {
  return process.env.SKILLHARBOR_MONGO_URI ?? DEFAULT_MONGO_URI;
}

function resolveDbName() {
  return process.env.SKILLHARBOR_MONGO_DB ?? DEFAULT_DB_NAME;
}

export async function getMongoClient() {
  if (!clientPromise) {
    const client = new MongoClient(resolveMongoUri());
    clientPromise = client.connect();
  }

  return clientPromise;
}

export async function saveLeaderboardSnapshot(snapshot: LeaderboardSnapshot) {
  const client = await getMongoClient();
  const db = client.db(resolveDbName());
  const collection = db.collection<LeaderboardSnapshot>(COLLECTION_NAME);

  await collection.insertOne(snapshot);

  return snapshot;
}

export async function closeMongoClientForTests() {
  if (!clientPromise) {
    return;
  }

  const client = await clientPromise;
  await client.close();
  clientPromise = null;
}
