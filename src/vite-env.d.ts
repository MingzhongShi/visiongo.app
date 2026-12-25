/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** MIIT ICP filing number shown in the footer; set only by the China edition build. */
  readonly VITE_ICP_RECORD?: string;
}

/** The year the site was built (vite.config.ts `define`); used for the footer copyright. */
declare const __BUILD_YEAR__: number;
