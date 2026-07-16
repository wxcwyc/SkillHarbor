import { NextResponse } from "next/server";

import { UploadVideoError, uploadVideoFromFormData, type UploadVideoDeps } from "../../../../src/video/upload";

export async function handleUpload(
  formData: FormData,
  deps?: UploadVideoDeps,
): Promise<Response> {
  try {
    const result = await uploadVideoFromFormData(formData, deps);
    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof UploadVideoError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }

    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Upload failed" },
      { status: 500 }
    );
  }
}
