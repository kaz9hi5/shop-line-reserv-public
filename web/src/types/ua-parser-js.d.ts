declare module 'ua-parser-js' {
  export interface IBrowser {
    name?: string;
    version?: string;
  }

  export interface IDevice {
    model?: string;
    type?: string;
    vendor?: string;
  }

  export interface IEngine {
    name?: string;
    version?: string;
  }

  export interface IOS {
    name?: string;
    version?: string;
  }

  export interface ICPU {
    architecture?: string;
  }

  export interface IResult {
    ua: string;
    browser: IBrowser;
    device: IDevice;
    engine: IEngine;
    os: IOS;
    cpu: ICPU;
  }

  export class UAParser {
    constructor(userAgent?: string, extensions?: Record<string, any>);
    getBrowser(): IBrowser;
    getDevice(): IDevice;
    getEngine(): IEngine;
    getOS(): IOS;
    getCPU(): ICPU;
    getUA(): string;
    getResult(): IResult;
    setUA(userAgent: string): UAParser;
  }
}

