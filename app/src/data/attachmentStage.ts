import type { Tone } from '../frame/kit';
import type { AttachmentStatus } from './attachments';

// An attachment's stage as a kit StageDot tone.
export const stageTone: Record<AttachmentStatus, Tone> = { flown: 'flown', prototype: 'prototype', designed: 'upcoming', reference: 'reference', defined: 'specified' };
