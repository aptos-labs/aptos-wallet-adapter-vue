import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  AccountAddress,
  AccountAuthenticator,
  AccountAuthenticatorSingleKey,
  AccountAuthenticatorVariant,
  AnyPublicKey,
  AnyPublicKeyVariant,
  AnySignature,
  AnySignatureVariant,
  Deserializer,
  Serializer,
  SigningScheme,
} from "@aptos-labs/ts-sdk";
import { AccountInfo } from "@aptos-labs/wallet-standard";

const ML_DSA_44_PUBLIC_KEY_LENGTH = 1312;
const ML_DSA_44_SIGNATURE_LENGTH = 2420;
const SLH_DSA_PUBLIC_KEY_LENGTH = 32;

describe("wallet-adapter-vue default ML-DSA-44 and SLH-DSA registration", () => {
  it("registers ML-DSA-44 and SLH-DSA-SHA2-128s variants when importing @aptos-labs/wallet-adapter-vue", async () => {
    const publicKeyBytes = new Uint8Array(ML_DSA_44_PUBLIC_KEY_LENGTH).fill(
      0x42,
    );
    const signatureBytes = new Uint8Array(ML_DSA_44_SIGNATURE_LENGTH).fill(
      0x24,
    );

    const anyPkSerializer = new Serializer();
    anyPkSerializer.serializeU32AsUleb128(AnyPublicKeyVariant.MlDsa44);
    anyPkSerializer.serializeBytes(publicKeyBytes);
    const anyPkBytes = anyPkSerializer.toUint8Array();

    const authSerializer = new Serializer();
    authSerializer.serializeU32AsUleb128(AccountAuthenticatorVariant.SingleKey);
    authSerializer.serializeU32AsUleb128(AnyPublicKeyVariant.MlDsa44);
    authSerializer.serializeBytes(publicKeyBytes);
    authSerializer.serializeU32AsUleb128(AnySignatureVariant.MlDsa44);
    authSerializer.serializeBytes(signatureBytes);
    const authenticatorBytes = authSerializer.toUint8Array();

    const address = AccountAddress.from(
      "0x044c40b6eb07f92061b21e81ccad59af7431cc5c16f9d87cc4f4a38bf8831373",
    );
    const accountInfoSerializer = new Serializer();
    address.serialize(accountInfoSerializer);
    accountInfoSerializer.serializeU32AsUleb128(SigningScheme.SingleKey);
    accountInfoSerializer.serializeU32AsUleb128(AnyPublicKeyVariant.MlDsa44);
    accountInfoSerializer.serializeBytes(publicKeyBytes);
    accountInfoSerializer.serializeStr("");
    const accountInfoBytes = accountInfoSerializer.toUint8Array();

    const slhPkBytes = new Uint8Array(SLH_DSA_PUBLIC_KEY_LENGTH).fill(0x11);
    const slhPkSerializer = new Serializer();
    slhPkSerializer.serializeU32AsUleb128(AnyPublicKeyVariant.SlhDsaSha2_128s);
    slhPkSerializer.serializeBytes(slhPkBytes);
    const slhPkBytesBcs = slhPkSerializer.toUint8Array();

    assert.throws(
      () => AnyPublicKey.deserialize(new Deserializer(anyPkBytes)),
      /@aptos-labs\/ts-sdk\/ml-dsa-44/,
    );
    assert.throws(
      () => AccountAuthenticator.deserialize(new Deserializer(authenticatorBytes)),
      /@aptos-labs\/ts-sdk\/ml-dsa-44/,
    );
    assert.throws(
      () => AccountInfo.deserialize(new Deserializer(accountInfoBytes)),
      /@aptos-labs\/ts-sdk\/ml-dsa-44/,
    );

    // Intentionally deferred dynamic import to assert side-effect registration on load.
    const adapterVue = await import("../dist/wallet-adapter-vue.js");

    assert.equal(typeof adapterVue.useWallet, "function");
    assert.equal(typeof adapterVue.WalletCore, "function");
    assert.equal(typeof adapterVue.isPetraWebWallet, "function");
    assert.equal(typeof adapterVue.getPetraWebWallets, "function");
    assert.equal(typeof adapterVue.PETRA_WEB_ACCOUNT_URL, "string");

    const decodedPk = AnyPublicKey.deserialize(new Deserializer(anyPkBytes));
    assert.ok(decodedPk instanceof AnyPublicKey);
    assert.equal(decodedPk.variant, AnyPublicKeyVariant.MlDsa44);
    assert.deepEqual(decodedPk.publicKey.toUint8Array(), publicKeyBytes);

    const decodedAuth = AccountAuthenticator.deserialize(
      new Deserializer(authenticatorBytes),
    );
    assert.ok(decodedAuth instanceof AccountAuthenticatorSingleKey);
    assert.equal(decodedAuth.public_key.variant, AnyPublicKeyVariant.MlDsa44);
    assert.ok(decodedAuth.signature instanceof AnySignature);
    assert.deepEqual(
      decodedAuth.signature.signature.toUint8Array(),
      signatureBytes,
    );

    const decodedAccountInfo = AccountInfo.deserialize(
      new Deserializer(accountInfoBytes),
    );
    assert.ok(decodedAccountInfo instanceof AccountInfo);
    assert.ok(decodedAccountInfo.address.equals(address));
    assert.ok(decodedAccountInfo.publicKey instanceof AnyPublicKey);
    assert.equal(
      decodedAccountInfo.publicKey.variant,
      AnyPublicKeyVariant.MlDsa44,
    );
    assert.deepEqual(
      decodedAccountInfo.publicKey.publicKey.toUint8Array(),
      publicKeyBytes,
    );

    const decodedSlhPk = AnyPublicKey.deserialize(
      new Deserializer(slhPkBytesBcs),
    );
    assert.ok(decodedSlhPk instanceof AnyPublicKey);
    assert.equal(decodedSlhPk.variant, AnyPublicKeyVariant.SlhDsaSha2_128s);
    assert.deepEqual(decodedSlhPk.publicKey.toUint8Array(), slhPkBytes);
  });
});
