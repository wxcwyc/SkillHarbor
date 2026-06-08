"use client";

import React, { useState } from "react";
import type { YoutubeHighlightTimelineItem } from "../../youtube/types";

type EditableItem = YoutubeHighlightTimelineItem & {
  isDirty?: boolean;
};

type Props = {
  items: YoutubeHighlightTimelineItem[];
  onSave: (items: YoutubeHighlightTimelineItem[]) => Promise<void>;
};

function msToTime(ms: number) {
  const totalSeconds = Math.floor(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

export function HighlightTimelineEditor({ items: initialItems, onSave }: Props) {
  const [items, setItems] = useState<EditableItem[]>(
    [...initialItems].sort((a, b) => a.order - b.order)
  );
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  function updateItem(index: number, patch: Partial<EditableItem>) {
    setItems((prev) =>
      prev.map((item, i) => (i === index ? { ...item, ...patch, isDirty: true } : item))
    );
  }

  async function handleSave() {
    setSaving(true);
    setSaveError(null);
    try {
      const payload: YoutubeHighlightTimelineItem[] = items.map((item, i) => ({
        candidateId: item.candidateId,
        title: item.title,
        startMs: item.startMs,
        endMs: item.endMs,
        enabled: item.enabled,
        order: i
      }));
      await onSave(payload);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div>
      <h3>Timeline Editor</h3>
      <table>
        <thead>
          <tr>
            <th>#</th>
            <th>Enabled</th>
            <th>Title</th>
            <th>Start</th>
            <th>End</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item, index) => (
            <tr key={item.candidateId} style={{ opacity: item.enabled ? 1 : 0.5 }}>
              <td>{index + 1}</td>
              <td>
                <input
                  type="checkbox"
                  aria-label={`Enable clip ${index + 1}`}
                  checked={item.enabled}
                  onChange={(e) => updateItem(index, { enabled: e.target.checked })}
                />
              </td>
              <td>
                <input
                  type="text"
                  aria-label={`Title for clip ${index + 1}`}
                  value={item.title}
                  onChange={(e) => updateItem(index, { title: e.target.value })}
                />
              </td>
              <td>
                <input
                  type="number"
                  aria-label={`Start ms for clip ${index + 1}`}
                  value={item.startMs}
                  onChange={(e) => updateItem(index, { startMs: Number(e.target.value) })}
                  style={{ width: 80 }}
                />
                <span> ({msToTime(item.startMs)})</span>
              </td>
              <td>
                <input
                  type="number"
                  aria-label={`End ms for clip ${index + 1}`}
                  value={item.endMs}
                  onChange={(e) => updateItem(index, { endMs: Number(e.target.value) })}
                  style={{ width: 80 }}
                />
                <span> ({msToTime(item.endMs)})</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <button onClick={handleSave} disabled={saving}>
        {saving ? "Saving..." : "Save Timeline"}
      </button>
      {saveError && <p style={{ color: "red" }}>{saveError}</p>}
    </div>
  );
}
