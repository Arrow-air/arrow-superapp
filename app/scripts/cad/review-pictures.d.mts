// Types for review-pictures.mjs, which the app imports from TypeScript.
export type PictureView = 'iso' | 'facing';
export type PictureState = 'before' | 'after' | 'overlay';
export interface HostedPicture { url: string; view: PictureView; state: PictureState }
export interface ReviewPictures { head: string; images: HostedPicture[] }

export declare const IMAGES_BRANCH: string;
export declare const PICTURES_HEADING: string;
export declare const PICTURE_VIEWS: PictureView[];
export declare const PICTURE_STATES: PictureState[];
export declare const PICTURE_LIMIT: number;
export declare const COMMENT_IMAGE_LIMIT: number;
export declare function imagesRepo(project: string): string;
export declare function viewLabel(view: string): string;
export declare function stateLabel(state: string): string;
export declare function picturePath(head: string, view: PictureView, state: PictureState, sha256: string): string;
export declare function commentImagePath(number: number, sha256: string): string;
export declare function imageUrl(project: string, path: string): string;
export declare function hostedImage(url: unknown, project?: string):
  | { project: string; kind: 'picture'; head: string; view: PictureView; state: PictureState }
  | { project: string; kind: 'comment'; number: number }
  | null;
export declare function picturesSection(options: {
  project: string; head: string; pictures: { view: PictureView; state: PictureState; path: string }[];
  linked?: { part: string; of: number } | null;
}): string;
export declare function readPictures(body: unknown, project: string): ReviewPictures | null;
export declare function commentImagesMarkdown(project: string, paths: string[]): string;
