"use client";

import React, { useEffect, useState } from "react";

type ProfileListItem = {
  id: string;
  source: "built-in" | "custom";
  active: boolean;
  profile: {
    name: string;
    scope: string;
    genre?: string;
    gameTitle?: string | null;
  };
  version: number;
};

type AdminState =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "ready"; profiles: ProfileListItem[] };

type EditorState =
  | { kind: "idle" }
  | { kind: "saving" }
  | { kind: "error"; message: string }
  | { kind: "success" };

async function fetchProfiles(): Promise<ProfileListItem[]> {
  const response = await fetch("/api/youtube/highlight-profiles");
  if (!response.ok) throw new Error("Failed to load profiles");
  const data = await response.json() as { profiles: ProfileListItem[] };
  return data.profiles;
}

async function saveProfile(json: string, active: boolean): Promise<void> {
  const profile = JSON.parse(json) as unknown;
  const response = await fetch("/api/youtube/highlight-profiles", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ profile, active })
  });
  if (!response.ok) {
    const data = await response.json() as { error?: string; details?: string[] };
    throw new Error(data.details?.join(", ") ?? data.error ?? "Save failed");
  }
}

export function HighlightProfileAdmin() {
  const [adminState, setAdminState] = useState<AdminState>({ kind: "loading" });
  const [editorJson, setEditorJson] = useState("");
  const [editorActive, setEditorActive] = useState(true);
  const [editorState, setEditorState] = useState<EditorState>({ kind: "idle" });

  useEffect(() => {
    fetchProfiles()
      .then((profiles) => setAdminState({ kind: "ready", profiles }))
      .catch((err: unknown) =>
        setAdminState({
          kind: "error",
          message: err instanceof Error ? err.message : "Unknown error"
        })
      );
  }, []);

  async function handleSave() {
    setEditorState({ kind: "saving" });
    try {
      await saveProfile(editorJson, editorActive);
      const profiles = await fetchProfiles();
      setAdminState({ kind: "ready", profiles });
      setEditorState({ kind: "success" });
    } catch (err) {
      setEditorState({
        kind: "error",
        message: err instanceof Error ? err.message : "Unknown error"
      });
    }
  }

  return (
    <div>
      <h2>Highlight Profiles</h2>

      {adminState.kind === "loading" && <p>Loading profiles...</p>}
      {adminState.kind === "error" && <p>Error: {adminState.message}</p>}

      {adminState.kind === "ready" && (
        <table>
          <thead>
            <tr>
              <th>ID</th>
              <th>Name</th>
              <th>Scope</th>
              <th>Genre</th>
              <th>Game</th>
              <th>Active</th>
              <th>Source</th>
              <th>Version</th>
            </tr>
          </thead>
          <tbody>
            {adminState.profiles.map((p) => (
              <tr key={p.id}>
                <td>{p.id}</td>
                <td>{p.profile.name}</td>
                <td>{p.profile.scope}</td>
                <td>{p.profile.genre ?? ""}</td>
                <td>{p.profile.gameTitle ?? ""}</td>
                <td>{p.active ? "Yes" : "No"}</td>
                <td>{p.source}</td>
                <td>{p.version}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <h3>Create / Update Profile</h3>
      <textarea
        aria-label="Profile JSON"
        value={editorJson}
        onChange={(e) => {
          setEditorJson(e.target.value);
          setEditorState({ kind: "idle" });
        }}
        rows={16}
        style={{ width: "100%", fontFamily: "monospace" }}
      />
      <label>
        <input
          type="checkbox"
          checked={editorActive}
          onChange={(e) => setEditorActive(e.target.checked)}
        />
        {" Active"}
      </label>
      <br />
      <button onClick={handleSave} disabled={editorState.kind === "saving"}>
        {editorState.kind === "saving" ? "Saving..." : "Save Profile"}
      </button>
      {editorState.kind === "error" && (
        <p style={{ color: "red" }}>Validation error: {editorState.message}</p>
      )}
      {editorState.kind === "success" && <p style={{ color: "green" }}>Saved.</p>}
    </div>
  );
}
