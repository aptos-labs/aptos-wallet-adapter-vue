import {
  AccountAuthenticator,
  AccountInfo,
  AdapterWallet,
  AnyRawTransaction,
  InputTransactionData,
  NetworkInfo,
  AptosSignMessageInput,
  AptosSignMessageOutput,
  AdapterNotDetectedWallet,
  Network,
  AptosChangeNetworkOutput,
  PendingTransactionResponse,
  InputSubmitTransactionData,
  AvailableWallets,
  DappConfig,
  isPetraWebWallet,
  removeLocalStorage,
  WalletCore,
  WalletCoreEvents,
} from "@aptos-labs/wallet-adapter-core";
import {
  ref,
  Ref,
  watch,
  onBeforeUnmount,
  MaybeRef,
  unref,
  computed,
  ComputedRef,
  toRaw,
  shallowRef,
  markRaw,
  triggerRef,
} from "vue";

export interface WalletContextState {
  connected: ComputedRef<boolean>;
  isLoading: ComputedRef<boolean>;
  account: ComputedRef<AccountInfo | null>;
  network: ComputedRef<NetworkInfo | null>;
  wallet: ComputedRef<AdapterWallet | null>;
  wallets?: Ref<ReadonlyArray<AdapterWallet>>;
  hiddenWallets?: Ref<ReadonlyArray<AdapterWallet>>;
  notDetectedWallets?: Ref<ReadonlyArray<AdapterNotDetectedWallet>>;
  autoConnect: Ref<boolean>;
  connect(walletName: string): void;
  disconnect(): void;
  signAndSubmitTransaction(transaction: InputTransactionData): Promise<any>;
  signTransaction(
    transactionOrPayload: AnyRawTransaction | InputTransactionData,
    asFeePayer?: boolean,
  ): Promise<{
    authenticator: AccountAuthenticator;
    rawTransaction: Uint8Array;
  }>;
  submitTransaction(
    transaction: InputSubmitTransactionData,
  ): Promise<PendingTransactionResponse>;
  signMessage(message: AptosSignMessageInput): Promise<AptosSignMessageOutput>;
  signMessageAndVerify(message: AptosSignMessageInput): Promise<boolean>;
  changeNetwork(network: Network): Promise<AptosChangeNetworkOutput>;
}

export interface AptosWalletProviderProps {
  disableTelemetry?: boolean;
  optInWallets?: ReadonlyArray<AvailableWallets>;
  hideWallets?: ReadonlyArray<AvailableWallets>;
  dappConfig?: DappConfig;
  onError?: (error: any) => void;
}

const LOCAL_STORAGE_KEY = "AptosWalletName";

const initialState: {
  account: AccountInfo | null;
  network: NetworkInfo | null;
  connected: boolean;
  wallet: AdapterWallet | null;
} = {
  account: null,
  network: null,
  connected: false,
  wallet: null,
};

const walletCore = shallowRef<WalletCore>();
const state = ref({ ...initialState });
const wallets = shallowRef<AdapterWallet[]>([]);
const hiddenWallets = shallowRef<AdapterWallet[]>([]);
const notDetectedWallets = shallowRef<AdapterNotDetectedWallet[]>([]);
const autoConnect = ref(false);
const isConnecting = ref(false);

function getWalletCoreInstance(
  optInWallets: readonly AvailableWallets[] | undefined,
  dappConfig: DappConfig | undefined,
  disableTelemetry: boolean | undefined,
  hideWallets: readonly AvailableWallets[] | undefined,
) {
  if (!walletCore.value) {
    walletCore.value = new WalletCore(
      optInWallets ?? [],
      dappConfig,
      disableTelemetry,
      hideWallets,
    );
    Object.assign(wallets.value, walletCore.value.wallets);
    Object.assign(hiddenWallets.value, walletCore.value.hiddenWallets);
  }
  return walletCore.value;
}

/**
 *
 * @param {AptosWalletProviderProps} props - Optional object with properties for
 * configuring the wallet adapter.
 * @return {WalletContextState}
 */
export function useWallet(
  props?: AptosWalletProviderProps,
): WalletContextState {
  const { disableTelemetry, optInWallets, hideWallets, dappConfig, onError } =
    props ?? {};

  const walletCoreInstance = getWalletCoreInstance(
    optInWallets,
    dappConfig,
    disableTelemetry,
    hideWallets,
  );

  const connect = async (walletName: string) => {
    try {
      isConnecting.value = true;
      await walletCoreInstance.connect(walletName);
    } catch (error: any) {
      if (onError) onError(error);
      return Promise.reject(error);
    } finally {
      isConnecting.value = false;
    }
  };

  const disconnect = async () => {
    try {
      await walletCoreInstance.disconnect();
    } catch (error) {
      if (onError) onError(error);
      return Promise.reject(error);
    }
  };

  const signTransaction = async (
    transaction: AnyRawTransaction | InputTransactionData,
    asFeePayer?: boolean,
  ): Promise<{
    authenticator: AccountAuthenticator;
    rawTransaction: Uint8Array;
  }> => {
    try {
      return await walletCoreInstance.signTransaction({
        transactionOrPayload: transaction,
        asFeePayer,
      });
    } catch (error: any) {
      if (onError) onError(error);
      return Promise.reject(error);
    }
  };

  const signMessage = async (
    message: AptosSignMessageInput,
  ): Promise<AptosSignMessageOutput> => {
    try {
      return await walletCoreInstance.signMessage(message);
    } catch (error: any) {
      if (onError) onError(error);
      return Promise.reject(error);
    }
  };

  const signMessageAndVerify = async (
    message: AptosSignMessageInput,
  ): Promise<boolean> => {
    try {
      return await walletCoreInstance.signMessageAndVerify(message);
    } catch (error: any) {
      if (onError) onError(error);
      return Promise.reject(error);
    }
  };

  const submitTransaction = async (
    transaction: InputSubmitTransactionData,
  ): Promise<PendingTransactionResponse> => {
    try {
      return await walletCoreInstance.submitTransaction(transaction);
    } catch (error: any) {
      if (onError) onError(error);
      return Promise.reject(error);
    }
  };

  const signAndSubmitTransaction = async (
    transaction: InputTransactionData,
  ) => {
    try {
      return await walletCoreInstance.signAndSubmitTransaction(transaction);
    } catch (error: any) {
      if (onError) onError(error);
      return Promise.reject(error);
    }
  };

  const changeNetwork = async (network: Network) => {
    try {
      return await walletCoreInstance.changeNetwork(network);
    } catch (error: any) {
      if (onError) onError(error);
      return Promise.reject(error);
    }
  };

  const handleReadyStateChange = (updatedWallet: MaybeRef<AdapterWallet>) => {
    const raw = unref(updatedWallet);
    const idx = wallets.value.findIndex((w) => w.name === raw.name);
    if (idx !== -1) {
      wallets.value[idx].readyState = raw.readyState;
      triggerRef(wallets);
    }
  };

  const handleStandardWalletsAdded = (
    standardWallet: MaybeRef<AdapterWallet>,
  ) => {
    const raw = markRaw(unref(standardWallet));
    const idx = wallets.value.findIndex((w) => w.name === raw.name);
    if (idx !== -1) {
      wallets.value[idx] = raw;
    } else {
      wallets.value = [...wallets.value, raw];
    }
    triggerRef(wallets);
  };

  const handleStandardWalletsHiddenAdded = (
    standardWallet: MaybeRef<AdapterWallet>,
  ) => {
    const raw = markRaw(unref(standardWallet));
    const idx = hiddenWallets.value.findIndex((w) => w.name === raw.name);
    if (idx !== -1) {
      hiddenWallets.value[idx] = raw;
    } else {
      hiddenWallets.value = [...hiddenWallets.value, raw];
    }
    triggerRef(hiddenWallets);
  };

  const handleStandardNotDetectedWalletsAdded = (
    notDetectedWallet: MaybeRef<AdapterNotDetectedWallet>,
  ): void => {
    const raw = markRaw(unref(notDetectedWallet));
    const idx = notDetectedWallets.value.findIndex((w) => w.name === raw.name);
    if (idx !== -1) {
      notDetectedWallets.value[idx] = raw;
    } else {
      notDetectedWallets.value = [...notDetectedWallets.value, raw];
    }
    triggerRef(notDetectedWallets);
  };

  const handleConnect = () => {
    const newState = {
      ...state.value,
      connected: true,
      account: walletCoreInstance.account || null,
      network: walletCoreInstance.network || null,
      wallet: walletCoreInstance.wallet || null,
    };
    Object.assign(state.value, newState);
  };

  const handleDisconnect = () => {
    if (!state.value.connected) {
      return;
    }
    const newState = {
      ...state.value,
      connected: false,
      account: null,
      network: null,
      wallet: null,
    };
    Object.assign(state.value, newState);
  };

  const handleAccountChange = () => {
    if (!state.value.connected) {
      return;
    }
    if (!walletCoreInstance.wallet) {
      return;
    }
    const newState = {
      ...state.value,
      account: walletCoreInstance.account,
    };

    Object.assign(state.value, newState);
  };

  const handleNetworkChange = () => {
    if (!state.value.connected) {
      return;
    }
    if (!walletCoreInstance.wallet) {
      return;
    }

    const newState = {
      ...state.value,
      network: walletCoreInstance.network,
    };

    Object.assign(state.value, newState);
  };

  const eventHandlers: Record<
    keyof WalletCoreEvents,
    (args?: MaybeRef<any>) => void
  > = {
    connect: handleConnect,
    disconnect: handleDisconnect,
    accountChange: handleAccountChange,
    networkChange: handleNetworkChange,
    standardWalletsAdded: handleStandardWalletsAdded,
    standardWalletsHiddenAdded: handleStandardWalletsHiddenAdded,
    standardNotDetectedWalletAdded: handleStandardNotDetectedWalletsAdded,
  };

  onBeforeUnmount(() => {
    if (walletCoreInstance) {
      Object.keys(eventHandlers).forEach((event) => {
        walletCoreInstance.off(
          event as keyof WalletCoreEvents,
          eventHandlers[event as keyof WalletCoreEvents],
        );
      });
    }
    walletCore.value = undefined;
    wallets.value = [];
    hiddenWallets.value = [];
    notDetectedWallets.value = [];
    Object.assign(state.value, initialState);
  });

  watch(
    () => walletCoreInstance,
    (newWalletCore) => {
      if (newWalletCore) {
        Object.keys(eventHandlers).forEach((event) => {
          walletCoreInstance.on(
            event as keyof WalletCoreEvents,
            eventHandlers[event as keyof WalletCoreEvents],
          );
        });
      }
    },
    {
      immediate: true,
    },
  );

  watch(
    autoConnect,
    async (newAutoConnect) => {
      if (newAutoConnect) {
        const walletName = localStorage.getItem(LOCAL_STORAGE_KEY);
        if (walletName && !state.value.connected) {
          const selectedWallet = [
            ...walletCoreInstance.wallets,
            ...walletCoreInstance.hiddenWallets,
          ].find((w) => w.name === walletName);
          if (
            selectedWallet &&
            isPetraWebWallet(selectedWallet, false) &&
            selectedWallet.accounts.length === 0
          ) {
            // Petra Web has no session to restore; forget the stored wallet
            // instead of opening a popup without a user gesture.
            removeLocalStorage();
            isConnecting.value = false;
          } else {
            await connect(walletName);
          }
        } else {
          isConnecting.value = false;
        }
      }
    },
    {
      immediate: true,
    },
  );

  watch(
    () => state.value.connected,
    (connected) => {
      if (connected) {
        walletCoreInstance.onAccountChange();
        walletCoreInstance.onNetworkChange();
      }
    },
    {
      immediate: true,
    },
  );

  return {
    connected: computed(() => state.value.connected),
    isLoading: computed(() => isConnecting.value),
    account: computed(() => state.value.account),
    network: computed(() => state.value.network),
    wallet: computed(() => state.value.wallet),
    wallets,
    hiddenWallets,
    autoConnect,
    connect,
    disconnect,
    signAndSubmitTransaction,
    signTransaction,
    submitTransaction,
    signMessage,
    signMessageAndVerify,
    changeNetwork,
  };
}
