import { NextResponse } from "next/server";

import { handleUpload } from "./handler";

export const runtime = "nodejs";

export async function POST(request: Request) {
  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json({ error: "Invalid form data" }, { status: 400 });
  }
  return handleUpload(formData);
}
