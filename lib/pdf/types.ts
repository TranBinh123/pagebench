export type Rotation = 0 | 90 | 180 | 270;

export interface PageRef {
  id: string;
  srcId: string;
  index: number;
  rotation: Rotation;
}

export interface DocModel {
  id: string;
  name: string;
  pages: PageRef[];
  /** The page list as first loaded; every edit replaces `pages`, so a difference means the file was edited. */
  loadedPages?: PageRef[];
}

export type ExportQuality = 'original' | 'balanced' | 'small';

export interface ExportJob {
  name: string;
  pages: { srcId: string; index: number; rotation: Rotation }[];
}
