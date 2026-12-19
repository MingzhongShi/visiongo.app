import { bilingual } from '../bilingual';

export const changesPanelText = bilingual({
  en: {
    title: 'Change history',
    description: 'Every saved change to your stations’ inspection workflows: who made it, how it was approved, and rollbacks.',
    loading: 'Loading…',
    none: 'No workflow change has been saved yet.',
    more: 'Show older changes',
    theCloudService: 'The cloud service is unavailable; please try again later',
    couldNotLoad: 'Could not load the change history',
    approval: (value: string) => ({ manual: 'Confirmed by an engineer', authorized: 'Within a granted authorization', none: 'No approval' } as Record<string, string>)[value] || value,
    trigger: (value: string) => ({ save: 'Saved in VisionStudio', edge_change: 'Agent change', production_start: 'Production started', rollback: 'Rollback', close: 'Saved on close', baseline: 'Baseline' } as Record<string, string>)[value] || value,
    rolledBack: (commit: string) => `rolls back ${commit}`,
  },
  zh: {
    title: '变更记录',
    description: '各工位检测流程每次保存的改动：谁改的、怎么批准的、有没有回滚。',
    loading: '正在加载…',
    none: '还没有保存过流程改动。',
    more: '查看更早的改动',
    theCloudService: '云服务暂时不可用，请稍后再试',
    couldNotLoad: '变更记录加载失败',
    approval: (value: string) => ({ manual: '工程师确认', authorized: '在已授权范围内', none: '未经批准' } as Record<string, string>)[value] || value,
    trigger: (value: string) => ({ save: '在 VisionStudio 保存', edge_change: '智能体改动', production_start: '开始生产', rollback: '回滚', close: '关闭时保存', baseline: '基线' } as Record<string, string>)[value] || value,
    rolledBack: (commit: string) => `回滚了 ${commit}`,
  },
});
