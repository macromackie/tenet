/** The error the examiner throws when it is asked for a job it must never do. */

import { Data } from 'effect';

/** A job the examiner refuses before any model is called. */
export class ExaminerRefused extends Data.TaggedError('ExaminerRefused')<{ readonly message: string }> {}
