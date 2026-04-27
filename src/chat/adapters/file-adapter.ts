export type FileCandidate = {
  path: string;
  name: string;
};

export type FileAdapter = {
  findFiles: (query: string) => Promise<FileCandidate[]>;
  openFile: (path: string) => Promise<{
    path: string;
  }>;
};

function rankCandidates(fileQuery: string, matches: FileCandidate[]) {
  const exactLower = fileQuery.toLowerCase();

  return [...matches].sort((left, right) => {
    const leftExact = left.name.toLowerCase() === exactLower ? 1 : 0;
    const rightExact = right.name.toLowerCase() === exactLower ? 1 : 0;

    return rightExact - leftExact;
  });
}

export async function prepareFileOpenProposal(input: {
  fileQuery: string;
  adapter: FileAdapter;
}) {
  const matches = rankCandidates(input.fileQuery, await input.adapter.findFiles(input.fileQuery));

  return {
    matches,
    selected: matches[0]
  };
}

export async function executeFileOpen(input: {
  path: string;
  adapter: FileAdapter;
}) {
  return input.adapter.openFile(input.path);
}
