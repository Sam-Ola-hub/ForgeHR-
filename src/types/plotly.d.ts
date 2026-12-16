declare module "plotly.js-dist-min" {
  import type { Config, Data, Layout } from "plotly.js";

  const Plotly: {
    react(
      root: HTMLElement | string,
      data: Data[],
      layout?: Partial<Layout>,
      config?: Partial<Config>
    ): Promise<HTMLElement>;
    newPlot(
      root: HTMLElement | string,
      data: Data[],
      layout?: Partial<Layout>,
      config?: Partial<Config>
    ): Promise<HTMLElement>;
    purge(root: HTMLElement | string): void;
    Plots: {
      resize(root: HTMLElement | string): void;
    };
  };

  export default Plotly;
}
