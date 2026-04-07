import { keccak_256 } from "js-sha3";

const SECP256K1_P = BigInt("0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEFFFFFC2F");

function mod(a: bigint, m: bigint): bigint {
  const result = a % m;
  return result >= 0n ? result : result + m;
}

function modPow(base: bigint, exponent: bigint, modulus: bigint): bigint {
  let result = 1n;
  let b = mod(base, modulus);
  let e = exponent;

  while (e > 0n) {
    if (e & 1n) {
      result = mod(result * b, modulus);
    }

    b = mod(b * b, modulus);
    e >>= 1n;
  }

  return result;
}

function hexToBigInt(hex: string): bigint {
  return BigInt(`0x${hex}`);
}

function bigIntToBytes32(value: bigint): Uint8Array {
  const hex = value.toString(16).padStart(64, "0");
  return Uint8Array.from(hex.match(/.{1,2}/g)?.map((byte) => Number.parseInt(byte, 16)) ?? []);
}

function hexToBytes(hex: string): Uint8Array {
  const normalized = hex.startsWith("0x") ? hex.slice(2) : hex;
  return Uint8Array.from(
    normalized.match(/.{1,2}/g)?.map((byte) => Number.parseInt(byte, 16)) ?? []
  );
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

function checksumAddress(address: string): string {
  const lower = address.toLowerCase().replace(/^0x/, "");
  const hash = keccak_256(lower);

  let output = "0x";
  for (let index = 0; index < lower.length; index += 1) {
    output += Number.parseInt(hash[index], 16) >= 8 ? lower[index].toUpperCase() : lower[index];
  }

  return output;
}

export function compressedSecp256k1ToEthereumAddress(publicKey: string): string | null {
  const normalized = publicKey.startsWith("0x") ? publicKey.slice(2) : publicKey;

  if (normalized.length !== 66) {
    return null;
  }

  const prefix = normalized.slice(0, 2);
  if (prefix !== "02" && prefix !== "03") {
    return null;
  }

  const x = hexToBigInt(normalized.slice(2));
  const ySquared = mod(x ** 3n + 7n, SECP256K1_P);
  const yRoot = modPow(ySquared, (SECP256K1_P + 1n) / 4n, SECP256K1_P);

  const isOdd = (yRoot & 1n) === 1n;
  const shouldBeOdd = prefix === "03";
  const y = isOdd === shouldBeOdd ? yRoot : SECP256K1_P - yRoot;

  const xBytes = bigIntToBytes32(x);
  const yBytes = bigIntToBytes32(y);

  const uncompressed = new Uint8Array(64);
  uncompressed.set(xBytes, 0);
  uncompressed.set(yBytes, 32);

  const hashHex = keccak_256(hexToBytes(bytesToHex(uncompressed)));
  const addressLower = `0x${hashHex.slice(-40)}`;

  return checksumAddress(addressLower);
}