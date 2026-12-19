import { bilingual } from '../bilingual';

export const stationsPanelText = bilingual({
  en: {
    title: 'My stations',
    description: 'Inspection stations of this organization that have connected to VisionCloud.',
    loading: 'Loading…',
    none: 'No station has connected to VisionCloud yet. A station appears here after VisionStudio signs in on it.',
    theCloudService: 'The cloud service is unavailable; please try again later',
    couldNotLoad: 'Could not load stations',
    station: 'Station',
    project: 'Project',
    version: 'Version',
    lastSeen: 'Last seen',
    online: 'Online',
    offline: 'Offline',
    stage: (value: string) => ({ commissioning: 'Commissioning', trial_production: 'Trial production', mass_production: 'Mass production' } as Record<string, string>)[value] || value,
  },
  zh: {
    title: '我的工位',
    description: '本组织连过 VisionCloud 的检测工位。',
    loading: '正在加载…',
    none: '还没有工位连过 VisionCloud。工位上的 VisionStudio 登录后会出现在这里。',
    theCloudService: '云服务暂时不可用，请稍后再试',
    couldNotLoad: '工位加载失败',
    station: '工位',
    project: '项目',
    version: '版本',
    lastSeen: '最近在线',
    online: '在线',
    offline: '离线',
    stage: (value: string) => ({ commissioning: '调试', trial_production: '试产', mass_production: '量产' } as Record<string, string>)[value] || value,
  },
});
