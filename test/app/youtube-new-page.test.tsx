import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";

const mockPush = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush })
}));

import { UrlInputForm } from "../../src/ui/youtube/url-input-form";

afterEach(() => {
  cleanup();
  mockPush.mockReset();
});

describe("UrlInputForm", () => {
  test("submit button is disabled when input is empty", () => {
    render(<UrlInputForm />);
    expect(screen.getByRole("button", { name: /analyze/i }).hasAttribute("disabled")).toBe(true);
  });

  test("valid youtube watch URL redirects to video page", () => {
    render(<UrlInputForm />);
    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" }
    });
    fireEvent.click(screen.getByRole("button", { name: /analyze/i }));
    expect(mockPush).toHaveBeenCalledWith("/youtube/dQw4w9WgXcQ");
  });

  test("valid youtu.be short URL redirects to video page", () => {
    render(<UrlInputForm />);
    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "https://youtu.be/dQw4w9WgXcQ" }
    });
    fireEvent.click(screen.getByRole("button", { name: /analyze/i }));
    expect(mockPush).toHaveBeenCalledWith("/youtube/dQw4w9WgXcQ");
  });

  test("youtube shorts URL redirects to video page", () => {
    render(<UrlInputForm />);
    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "https://www.youtube.com/shorts/abc123" }
    });
    fireEvent.click(screen.getByRole("button", { name: /analyze/i }));
    expect(mockPush).toHaveBeenCalledWith("/youtube/abc123");
  });

  test("invalid URL shows error and does not redirect", () => {
    render(<UrlInputForm />);
    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "https://vimeo.com/123456" }
    });
    fireEvent.click(screen.getByRole("button", { name: /analyze/i }));
    expect(mockPush).not.toHaveBeenCalled();
    expect(screen.getByText(/invalid youtube url/i)).toBeDefined();
  });

  test("non-url text shows error and does not redirect", () => {
    render(<UrlInputForm />);
    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "not a url at all" }
    });
    fireEvent.click(screen.getByRole("button", { name: /analyze/i }));
    expect(mockPush).not.toHaveBeenCalled();
    expect(screen.getByText(/invalid youtube url/i)).toBeDefined();
  });
});
