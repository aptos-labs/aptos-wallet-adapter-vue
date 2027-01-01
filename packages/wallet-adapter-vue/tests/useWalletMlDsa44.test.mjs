import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { createRenderer, defineComponent, h, nextTick } from "vue";
import {
  Account,
  AccountAddress,
  AccountAuthenticator,
  AccountAuthenticatorMultiKey,
  AccountAuthenticatorSingleKey,
  AnyPublicKey,
  AnyPublicKeyVariant,
  AnySignature,
  ChainId,
  Deserializer,
  EntryFunction,
  MultiKey,
  MultiKeyAccount,
  Network,
  RawTransaction,
  SigningSchemeInput,
  SimpleTransaction,
  TransactionPayloadEntryFunction,
  U64,
} from "@aptos-labs/ts-sdk";
import {
  APTOS_CHAINS,
  AccountInfo,
  UserResponseStatus,
  registerWallet,
} from "@aptos-labs/wallet-standard";
import { useWallet } from "../dist/wallet-adapter-vue.js";

// Cross-SDK ML-DSA-44 mnemonic derivation vector 1 (m/44'/637'/0'/0'/0')
const CANONICAL_MNEMONIC =
  "shoot island position soft burden budget tooth cruel issue economy destroy above";
const CANONICAL_PATH = "m/44'/637'/0'/0'/0'";
const CANONICAL_ML_DSA_44_ADDRESS =
  "0x615700dfe38d7d9d81e8a7e812039a33fcbd5348d09c6bbcda4459c68d74764a";

function createHeadlessWindow() {
  const target = new EventTarget();
  const storage = new Map();
  const localStorage = {
    getItem: (key) => (storage.has(key) ? storage.get(key) : null),
    setItem: (key, value) => storage.set(String(key), String(value)),
    removeItem: (key) => storage.delete(key),
    clear: () => storage.clear(),
  };

  return {
    window: Object.assign(target, {
      localStorage,
      navigator: { userAgent: "node-test" },
    }),
    localStorage,
  };
}

function mountComposable(setupFn) {
  const noop = () => {};
  const { createApp } = createRenderer({
    patchProp: noop,
    insert: noop,
    remove: noop,
    createElement: () => ({}),
    createText: () => ({}),
    createComment: () => ({}),
    setText: noop,
    setElementText: noop,
    parentNode: () => null,
    nextSibling: () => null,
  });

  let result;
  const app = createApp(
    defineComponent({
      setup() {
        result = setupFn();
        return () => h("div");
      },
    }),
  );
  app.mount({});

  return {
    result,
    unmount: () => app.unmount(),
  };
}

function buildTestSimpleTransaction(sender) {
  const payload = new TransactionPayloadEntryFunction(
    EntryFunction.build("0x1::aptos_account", "transfer", [], [
      AccountAddress.from("0x1"),
      new U64(1),
    ]),
  );
  return new SimpleTransaction(
    new RawTransaction(
      sender,
      0n,
      payload,
      2000n,
      100n,
      BigInt(Math.floor(Date.now() / 1000) + 600),
      new ChainId(2),
    ),
  );
}

function createMockStandardWallet({ name, initialSigner }) {
  let activeSigner = initialSigner;
  let accountChangeCallback = null;
  let tamperNextMessage = false;

  const toAccountInfo = (signer) =>
    new AccountInfo({
      address: signer.accountAddress,
      publicKey: signer.publicKey,
    });

  const wallet = {
    name,
    version: "1.0.0",
    url: "https://example.com",
    icon: "data:image/png;base64,iVBORw0KGgo=",
    chains: APTOS_CHAINS,
    get accounts() {
      return [
        {
          address: activeSigner.accountAddress.toString(),
          publicKey: activeSigner.publicKey.toUint8Array(),
          chains: APTOS_CHAINS,
          features: ["aptos:connect"],
        },
      ];
    },
    features: {
      "aptos:connect": {
        version: "1.0.0",
        connect: async () => ({
          status: UserResponseStatus.APPROVED,
          args: toAccountInfo(activeSigner),
        }),
      },
      "aptos:disconnect": {
        version: "1.0.0",
        disconnect: async () => {},
      },
      "aptos:account": {
        version: "1.0.0",
        account: async () => toAccountInfo(activeSigner),
      },
      "aptos:network": {
        version: "1.0.0",
        network: async () => ({
          name: Network.LOCAL,
          chainId: 4,
          url: "http://127.0.0.1:8080/v1",
        }),
      },
      "aptos:signTransaction": {
        version: "1.0.0",
        signTransaction: async (transaction) => ({
          status: UserResponseStatus.APPROVED,
          args: activeSigner.signTransactionWithAuthenticator(transaction),
        }),
      },
      "aptos:signMessage": {
        version: "1.0.0",
        signMessage: async (input) => {
          const fullMessage = `APTOS\nmessage: ${input.message}\nnonce: ${input.nonce}`;
          const signedPayload = tamperNextMessage
            ? `${fullMessage}-tampered`
            : fullMessage;
          tamperNextMessage = false;
          const signature = activeSigner.sign(
            new TextEncoder().encode(signedPayload),
          );
          return {
            status: UserResponseStatus.APPROVED,
            args: {
              address: activeSigner.accountAddress.toString(),
              fullMessage,
              message: input.message,
              nonce: input.nonce,
              prefix: "APTOS",
              signature,
            },
          };
        },
      },
      "aptos:onAccountChange": {
        version: "1.0.0",
        onAccountChange: async (cb) => {
          accountChangeCallback = cb;
        },
      },
      "aptos:onNetworkChange": {
        version: "1.0.0",
        onNetworkChange: async () => {},
      },
    },
  };

  return {
    wallet,
    tamperNextMessageSign: () => {
      tamperNextMessage = true;
    },
    switchSigner: async (nextSigner) => {
      activeSigner = nextSigner;
      if (accountChangeCallback) {
        await accountChangeCallback(toAccountInfo(nextSigner));
      }
    },
  };
}

describe("useWallet Vue composable with ML-DSA-44 and mixed MultiKey accounts", () => {
  const originalWindow = globalThis.window;
  const originalLocalStorage = globalThis.localStorage;

  before(() => {
    const env = createHeadlessWindow();
    globalThis.window = env.window;
    globalThis.localStorage = env.localStorage;
  });

  after(() => {
    if (originalWindow === undefined) {
      delete globalThis.window;
    } else {
      globalThis.window = originalWindow;
    }
    if (originalLocalStorage === undefined) {
      delete globalThis.localStorage;
    } else {
      globalThis.localStorage = originalLocalStorage;
    }
  });

  it("connects, signs messages/transactions, switches to mixed MultiKey, and resets on unmount", async () => {
    // Derived via ts-sdk using singleKeySchemeRegistry registered by @aptos-labs/wallet-adapter-vue
    const mlDsaAccount = Account.fromDerivationPath({
      scheme: SigningSchemeInput.MlDsa44,
      path: CANONICAL_PATH,
      mnemonic: CANONICAL_MNEMONIC,
    });

    assert.equal(
      mlDsaAccount.accountAddress.toString(),
      CANONICAL_ML_DSA_44_ADDRESS,
    );

    const ed25519Account = Account.generate({
      scheme: SigningSchemeInput.Ed25519,
    });
    const edMlMultiKey = new MultiKey({
      publicKeys: [ed25519Account.publicKey, mlDsaAccount.publicKey],
      signaturesRequired: 2,
    });
    const edMlMultiKeyAccount = new MultiKeyAccount({
      multiKey: edMlMultiKey,
      signers: [ed25519Account, mlDsaAccount],
    });

    const slhDsaAccount = Account.generate({
      scheme: SigningSchemeInput.SlhDsaSha2_128s,
    });
    const pqMultiKey = new MultiKey({
      publicKeys: [slhDsaAccount.publicKey, mlDsaAccount.publicKey],
      signaturesRequired: 2,
    });
    const pqMultiKeyAccount = new MultiKeyAccount({
      multiKey: pqMultiKey,
      signers: [slhDsaAccount, mlDsaAccount],
    });

    const { wallet, switchSigner, tamperNextMessageSign } =
      createMockStandardWallet({
        name: "ML-DSA-44 Vue Test Wallet",
        initialSigner: mlDsaAccount,
      });

    const { result: ctx, unmount } = mountComposable(() =>
      useWallet({
        disableTelemetry: true,
        dappConfig: { network: Network.LOCAL },
      }),
    );

    registerWallet(wallet);
    await nextTick();

    assert.ok(
      ctx.wallets.value.some((w) => w.name === "ML-DSA-44 Vue Test Wallet"),
      "registered standard wallet should appear in reactive wallets ref",
    );

    // 1. Connect with SingleKey ML-DSA-44 account
    await ctx.connect("ML-DSA-44 Vue Test Wallet");
    await nextTick();

    assert.equal(ctx.connected.value, true);
    assert.ok(ctx.account.value);
    assert.equal(
      ctx.account.value.address.toString(),
      CANONICAL_ML_DSA_44_ADDRESS,
    );
    assert.ok(ctx.account.value.publicKey instanceof AnyPublicKey);
    assert.equal(
      ctx.account.value.publicKey.variant,
      AnyPublicKeyVariant.MlDsa44,
    );
    assert.equal(
      ctx.account.value.publicKey.publicKey.toUint8Array().length,
      1312,
    );

    // AccountInfo BCS round-trip from reactive Vue account state
    const roundTrippedInfo = AccountInfo.deserialize(
      new Deserializer(ctx.account.value.bcsToBytes()),
    );
    assert.ok(roundTrippedInfo.address.equals(mlDsaAccount.accountAddress));
    assert.equal(
      roundTrippedInfo.publicKey.variant,
      AnyPublicKeyVariant.MlDsa44,
    );

    // 2. SingleKey ML-DSA-44 hedged signMessage & signMessageAndVerify
    const msgInput = { message: "Hello ML-DSA-44 Vue", nonce: "nonce-1" };
    const sigOut1 = await ctx.signMessage(msgInput);
    const sigOut2 = await ctx.signMessage(msgInput);
    assert.ok(sigOut1.signature instanceof AnySignature);
    assert.equal(sigOut1.signature.signature.toUint8Array().length, 2420);
    assert.notDeepEqual(
      sigOut1.signature.bcsToBytes(),
      sigOut2.signature.bcsToBytes(),
      "ML-DSA-44 signatures should be hedged (randomized) by default",
    );
    assert.equal(await ctx.signMessageAndVerify(msgInput), true);

    tamperNextMessageSign();
    assert.equal(await ctx.signMessageAndVerify(msgInput), false);

    // 3. SingleKey ML-DSA-44 signTransaction & authenticator BCS round-trip
    const singleTx = buildTestSimpleTransaction(mlDsaAccount.accountAddress);
    const singleSigned = await ctx.signTransaction(singleTx);
    assert.ok(
      singleSigned.authenticator instanceof AccountAuthenticatorSingleKey,
    );
    assert.equal(
      singleSigned.authenticator.public_key.variant,
      AnyPublicKeyVariant.MlDsa44,
    );
    const decodedSingleAuth = AccountAuthenticator.deserialize(
      new Deserializer(singleSigned.authenticator.bcsToBytes()),
    );
    assert.ok(decodedSingleAuth instanceof AccountAuthenticatorSingleKey);
    assert.equal(
      decodedSingleAuth.signature.signature.toUint8Array().length,
      2420,
    );

    // 4. Account change to mixed MultiKey (Ed25519 + ML-DSA-44)
    await switchSigner(edMlMultiKeyAccount);
    await nextTick();

    assert.equal(
      ctx.account.value.address.toString(),
      edMlMultiKeyAccount.accountAddress.toString(),
    );
    assert.ok(ctx.account.value.publicKey instanceof MultiKey);
    assert.equal(
      await ctx.signMessageAndVerify({
        message: "Hello Ed25519+ML-DSA-44 MultiKey",
        nonce: "nonce-2",
      }),
      true,
    );

    const multiTx = buildTestSimpleTransaction(
      edMlMultiKeyAccount.accountAddress,
    );
    const multiSigned = await ctx.signTransaction(multiTx);
    assert.ok(
      multiSigned.authenticator instanceof AccountAuthenticatorMultiKey,
    );
    const decodedMultiAuth = AccountAuthenticator.deserialize(
      new Deserializer(multiSigned.authenticator.bcsToBytes()),
    );
    assert.ok(decodedMultiAuth instanceof AccountAuthenticatorMultiKey);

    // 5. Account change to hybrid post-quantum MultiKey (SLH-DSA-SHA2-128s + ML-DSA-44)
    await switchSigner(pqMultiKeyAccount);
    await nextTick();

    assert.equal(
      ctx.account.value.address.toString(),
      pqMultiKeyAccount.accountAddress.toString(),
    );
    assert.ok(ctx.account.value.publicKey instanceof MultiKey);
    assert.equal(
      await ctx.signMessageAndVerify({
        message: "Hello SLH-DSA+ML-DSA-44 MultiKey",
        nonce: "nonce-3",
      }),
      true,
    );

    // 6. Unmount resets reactive state cleanly (does not leak mutated initialState)
    unmount();
    await nextTick();

    assert.equal(ctx.connected.value, false);
    assert.equal(ctx.account.value, null);
    assert.equal(ctx.wallet.value, null);
  });
});
