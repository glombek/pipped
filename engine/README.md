# Engine

[wildbg](https://github.com/carsten-wenderdel/wildbg), used under the MIT licence (`LICENSE-MIT`; it is also offered under Apache-2.0).

- **Code:** pinned to `d000b0e3c9b143640636882a657f27e67c89361f` in `../generator/Cargo.toml`.
- **Networks:** `neural-nets/` comes from the `nets` branch, commit `8c42b06f2ff4868431fc0372b2787e612537317d`. wildbg's `main` only embeds small demonstration ones.

The app runs the same networks: after changing them, rename `FILE` in `../src/engine/net.ts` and run `node scripts/nets.ts`.

Changing either one changes what the generator would produce, so bump `ENGINE` and `GENERATOR` in `../generator/src/format.rs`. Published challenges stay as they are.
