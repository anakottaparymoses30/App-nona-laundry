import type { Customer, Outlet, OwnerProfile } from '../types/laundry';
import { DEFAULT_OWNERS } from '../data/seedData';

export function getOwnersList(owners?: OwnerProfile[]): OwnerProfile[] {
  return owners && owners.length > 0 ? owners : DEFAULT_OWNERS;
}

export function getDefaultOwnerId(owners?: OwnerProfile[]): string {
  return getOwnersList(owners)[0]?.id || 'own-1';
}

export function resolveOwnerIdForOutlet(
  outlet: Pick<Outlet, 'ownerId'> | undefined,
  owners?: OwnerProfile[]
): string {
  const list = getOwnersList(owners);
  if (outlet?.ownerId && list.some((o) => o.id === outlet.ownerId)) {
    return outlet.ownerId;
  }
  return list[0]?.id || 'own-1';
}

export function getOutletsForOwner(
  outlets: Outlet[],
  ownerId: string,
  owners?: OwnerProfile[]
): Outlet[] {
  const defaultOwnerId = getDefaultOwnerId(owners);
  return outlets.filter((o) => (o.ownerId || defaultOwnerId) === ownerId);
}

export function getCustomersForOwner(
  customers: Customer[],
  ownerId: string,
  owners?: OwnerProfile[]
): Customer[] {
  const defaultOwnerId = getDefaultOwnerId(owners);
  return customers.filter((c) => (c.ownerId || defaultOwnerId) === ownerId);
}

export function getOwnerById(
  owners: OwnerProfile[] | undefined,
  ownerId?: string
): OwnerProfile | undefined {
  const list = getOwnersList(owners);
  if (!ownerId) return list[0];
  return list.find((o) => o.id === ownerId) || list[0];
}

export function canCustomerUseOutlet(
  customer: Pick<Customer, 'ownerId' | 'registeredOutletId'>,
  outlet: Pick<Outlet, 'id' | 'ownerId' | 'name'>,
  outlets: Outlet[],
  owners?: OwnerProfile[]
): {
  allowed: boolean;
  reason?: string;
  owner?: OwnerProfile;
  sharedOutlets: Outlet[];
} {
  const defaultOwnerId = getDefaultOwnerId(owners);
  const custOwnerId = customer.ownerId || defaultOwnerId;
  const outletOwnerId = outlet.ownerId || defaultOwnerId;
  const owner = getOwnerById(owners, custOwnerId);
  const sharedOutlets = getOutletsForOwner(outlets, custOwnerId, owners);

  if (custOwnerId !== outletOwnerId) {
    return {
      allowed: false,
      reason: `Member terdaftar di grup ${owner?.brandName || owner?.name || 'Owner lain'}, bukan pemilik ${outlet.name}.`,
      owner,
      sharedOutlets,
    };
  }

  if (
    owner &&
    owner.shareMemberAcrossOutlets === false &&
    customer.registeredOutletId &&
    customer.registeredOutletId !== outlet.id
  ) {
    const origin = outlets.find((o) => o.id === customer.registeredOutletId);
    return {
      allowed: false,
      reason: `Berbagi member lintas cabang sedang dimatikan. Member ini hanya berlaku di ${origin?.name || 'cabang asal'}.`,
      owner,
      sharedOutlets,
    };
  }

  return {
    allowed: true,
    owner,
    sharedOutlets,
  };
}
