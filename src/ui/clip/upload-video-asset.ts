export type VideoAssetUploadResult = {
  assetId?: string;
  videoId?: string;
  error?: string;
};

export type UploadProgress = {
  loaded: number;
  total: number;
  percent: number;
};

export function uploadVideoAsset(
  file: File,
  options: {
    pendingAssetId?: string;
    replacementAssetId?: string;
    onProgress?: (progress: UploadProgress) => void;
  } = {},
) {
  const form = new FormData();
  form.append("file", file);
  if (options.pendingAssetId) form.append("pendingAssetId", options.pendingAssetId);
  if (options.replacementAssetId) form.append("replacementAssetId", options.replacementAssetId);

  let request: XMLHttpRequest | null = new XMLHttpRequest();
  const promise = new Promise<VideoAssetUploadResult>((resolve, reject) => {
    request!.open("POST", "/api/video/assets/upload");
    request!.responseType = "json";
    request!.upload.onprogress = (event) => {
      if (!event.lengthComputable || event.total <= 0) return;
      options.onProgress?.({
        loaded: event.loaded,
        total: event.total,
        percent: Math.min(100, Math.round((event.loaded / event.total) * 100)),
      });
    };
    request!.onload = () => {
      const body = request?.response as VideoAssetUploadResult | null;
      const status = request?.status ?? 0;
      request = null;
      if (status < 200 || status >= 300) {
        reject(new Error(body?.error ?? `上传失败 (${status})`));
        return;
      }
      resolve(body ?? {});
    };
    request!.onerror = () => {
      request = null;
      reject(new Error("上传连接中断，请检查网络后重试"));
    };
    request!.onabort = () => {
      request = null;
      reject(new Error("上传已取消"));
    };
    request!.send(form);
  });

  return { promise, abort: () => request?.abort() };
}
