import { bilingual } from '../bilingual';

export const bugReportsPanelText = bilingual({
  en: {
    title: 'Reported problems',
    description: 'Problems your stations reported to VISIONGO, and how far each has come.',
    loading: 'Loading…',
    none: 'No problem has been reported from this organization.',
    theCloudService: 'The cloud service is unavailable; please try again later',
    couldNotLoad: 'Could not load the reported problems',
    problem: 'Problem',
    status: 'Status',
    updated: 'Updated',
    fixedIn: (version: string) => `Fixed in ${version}`,
    by: (name: string) => `by ${name}`,
    status_: (value: string) => ({
      submitted: 'Submitted', received: 'Received', fixing: 'Being fixed', fixed: 'Fixed', released: 'Fix released',
      needs_info: 'Needs more detail', accepted: 'Accepted', closed: 'Closed',
    } as Record<string, string>)[value] || value,
  },
  zh: {
    title: '问题处理进度',
    description: '本组织工位向 VISIONGO 提交的问题，以及每个问题处理到哪一步。',
    loading: '正在加载…',
    none: '本组织还没有提交过问题。',
    theCloudService: '云服务暂时不可用，请稍后再试',
    couldNotLoad: '问题列表加载失败',
    problem: '问题',
    status: '状态',
    updated: '更新时间',
    fixedIn: (version: string) => `已在 ${version} 修复`,
    by: (name: string) => `提交人 ${name}`,
    status_: (value: string) => ({
      submitted: '已提交', received: '已受理', fixing: '修复中', fixed: '已修复', released: '修复已发布',
      needs_info: '需要补充信息', accepted: '已确认', closed: '已关闭',
    } as Record<string, string>)[value] || value,
  },
});
