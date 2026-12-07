import { Task } from '../entities/task.entity.js';

export class PaginatedTasksDto {
  /**
   * Number of tasks in total, across all pages
   * @example 25
   */
  total: number;

  /** @example 1 */
  page: number;

  /** @example 10 */
  per_page: number;

  /** The tasks on this page, ordered by id, ascending */
  items: Task[];
}
