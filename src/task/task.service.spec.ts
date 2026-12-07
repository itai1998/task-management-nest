import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Task } from './entities/task.entity.js';
import { TaskService } from './task.service.js';

describe('TaskService', () => {
  let service: TaskService;
  const pageQuery = {
    select: vi.fn().mockReturnThis(),
    orderBy: vi.fn().mockReturnThis(),
    addOrderBy: vi.fn().mockReturnThis(),
    offset: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(),
    getRawMany: vi.fn(),
  };
  const repo = {
    find: vi.fn(),
    count: vi.fn(),
    createQueryBuilder: vi.fn(() => pageQuery),
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        TaskService,
        { provide: getRepositoryToken(Task), useValue: repo },
      ],
    }).compile();

    service = module.get<TaskService>(TaskService);
  });

  describe('findAllTasks', () => {
    const rows = (...ids: string[]) => ids.map((task_id) => ({ task_id }));

    it('returns the page with the total of all tasks', async () => {
      repo.count.mockResolvedValue(25);
      pageQuery.getRawMany.mockResolvedValue(rows('3', '2'));
      repo.find.mockResolvedValue([
        { task_id: '2', tags: [] },
        { task_id: '3', tags: [] },
      ]);

      const result = await service.findAllTasks({ page: 2, per_page: 2 });

      expect(result.total).toBe(25);
      expect(result.page).toBe(2);
      expect(result.per_page).toBe(2);
      expect(repo.find).toHaveBeenCalledWith({
        where: { task_id: expect.anything() },
        relations: { tags: true },
      });
    });

    it('slices the first page from offset 0', async () => {
      repo.count.mockResolvedValue(1);
      pageQuery.getRawMany.mockResolvedValue(rows('1'));
      repo.find.mockResolvedValue([{ task_id: '1', tags: [] }]);

      await service.findAllTasks({ page: 1, per_page: 10 });

      expect(pageQuery.offset).toHaveBeenCalledWith(0);
      expect(pageQuery.limit).toHaveBeenCalledWith(10);
    });

    it('slices a middle page from the right offset', async () => {
      repo.count.mockResolvedValue(30);
      pageQuery.getRawMany.mockResolvedValue(rows('11'));
      repo.find.mockResolvedValue([{ task_id: '11', tags: [] }]);

      await service.findAllTasks({ page: 3, per_page: 7 });

      expect(pageQuery.offset).toHaveBeenCalledWith(14);
      expect(pageQuery.limit).toHaveBeenCalledWith(7);
    });

    it('orders newest first, then by numeric id', async () => {
      repo.count.mockResolvedValue(0);
      pageQuery.getRawMany.mockResolvedValue([]);

      await service.findAllTasks({ page: 1, per_page: 10 });

      expect(pageQuery.orderBy).toHaveBeenCalledWith('task.created_at', 'DESC');
      expect(pageQuery.addOrderBy).toHaveBeenCalledWith(
        'CAST(task.task_id AS bigint)',
        'ASC',
      );
    });

    it('keeps the order of the page when it loads the tasks', async () => {
      repo.count.mockResolvedValue(3);
      pageQuery.getRawMany.mockResolvedValue(rows('11', '2', '10'));
      repo.find.mockResolvedValue([
        { task_id: '2', tags: [] },
        { task_id: '10', tags: [] },
        { task_id: '11', tags: [] },
      ]);

      const { items } = await service.findAllTasks({ page: 1, per_page: 10 });

      expect(items.map((task) => task.task_id)).toEqual(['11', '2', '10']);
    });

    it('returns no items for a page past the end', async () => {
      repo.count.mockResolvedValue(3);
      pageQuery.getRawMany.mockResolvedValue([]);

      await expect(
        service.findAllTasks({ page: 99, per_page: 10 }),
      ).resolves.toEqual({ total: 3, page: 99, per_page: 10, items: [] });
      expect(repo.find).not.toHaveBeenCalled();
    });

    it('sorts the tags of a task by numeric id', async () => {
      repo.count.mockResolvedValue(1);
      pageQuery.getRawMany.mockResolvedValue(rows('1'));
      repo.find.mockResolvedValue([
        {
          task_id: '1',
          tags: [{ tag_id: '10' }, { tag_id: '5' }, { tag_id: '6' }],
        },
      ]);

      const {
        items: [task],
      } = await service.findAllTasks({ page: 1, per_page: 10 });

      expect(task.tags.map((tag) => tag.tag_id)).toEqual(['5', '6', '10']);
    });
  });

  describe('writes', () => {
    const manager = {
      findOne: vi.fn(),
      findBy: vi.fn(),
      query: vi.fn(),
      create: vi.fn((_entity, task) => task),
      save: vi.fn(),
    };

    beforeEach(() => {
      Object.assign(repo, {
        manager: {
          ...manager,
          transaction: (work: (m: typeof manager) => unknown) => work(manager),
        },
      });
      manager.findOne.mockResolvedValue({ task_id: '4', tags: [] });
      manager.query.mockResolvedValue([{ id: '4' }]);
    });

    it('creates a task with defaults and a generated number', async () => {
      await service.createTask({ title: 'T', creator: 'dave' });

      expect(manager.save).toHaveBeenCalledWith(
        expect.objectContaining({
          task_id: '4',
          task_no: 'TASK-004',
          status: 0,
          priority: 1,
          last_editor: 'dave',
          due_date: null,
          tags: [],
        }),
      );
    });

    it('saves nothing when a tag does not exist', async () => {
      manager.findBy.mockResolvedValue([{ tag_id: '5' }]);

      await expect(
        service.createTask({ title: 'T', creator: 'd', tag_ids: ['5', '99'] }),
      ).rejects.toThrow('Tags not found: 99');
      expect(manager.save).not.toHaveBeenCalled();
    });

    it('keeps the fields an update leaves out', async () => {
      manager.findOne.mockResolvedValue({
        task_id: '4',
        title: 'Old',
        tags: [{ tag_id: '5' }],
      });

      await service.updateTask('4', {
        title: undefined,
        last_editor: 'alice',
      });

      expect(manager.save).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Old',
          tags: [{ tag_id: '5' }],
          last_editor: 'alice',
          updated_at: expect.any(Date),
        }),
      );
    });

    it('throws when the task to update does not exist', async () => {
      manager.findOne.mockResolvedValue(null);

      await expect(
        service.updateTask('99', { last_editor: 'alice' }),
      ).rejects.toThrow("Task with id '99' not found");
    });
  });
});
