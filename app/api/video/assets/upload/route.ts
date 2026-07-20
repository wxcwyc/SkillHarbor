import { NextResponse } from "next/server";

import { UploadVideoError, uploadVideoFromFormData } from "../../../../../src/video/upload";

export const runtime = "nodejs";

export async function POST(request: Request) {
  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json({ error: "Invalid form data" }, { status: 400 });
  }

  try {
    return NextResponse.json(await uploadVideoFromFormData(formData));
  } catch (error) {
    if (error instanceof UploadVideoError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }

    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Upload failed" },
      { status: 500 },
    );
  }
}
