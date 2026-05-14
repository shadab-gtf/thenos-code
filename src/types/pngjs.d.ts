declare module "pngjs" {
  export class PNG {
    public width: number;
    public height: number;
    public data: Buffer;

    public constructor(options: { readonly width: number; readonly height: number });

    public static sync: {
      readonly read: (buffer: Buffer) => PNG;
      readonly write: (png: PNG) => Buffer;
    };
  }
}
