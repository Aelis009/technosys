import { AsyncLocalStorage } from "node:async_hooks";

type Publish = (customerId: string) => void;
const publisher = new AsyncLocalStorage<Publish>();

export function withBookingNotifications<T>(publish: Publish, handle: () => T): T {
	return publisher.run(publish, handle);
}

export function notifyBookingAccepted(customerId: string) {
	publisher.getStore()?.(customerId);
}
