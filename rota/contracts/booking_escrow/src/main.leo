// booking_escrow.aleo — Rota prototype (Leo 4.5, testnet).
// Design A (see docs/decisions/001-escrow-privacy.md):
//  - deposit: traveler private Token -> public balance of this program (amount public, identity hidden)
//  - payout: public balance of this program -> private Token records of recipients (recipients hidden)
// Recipients/split, operator, traveler and arbiter appear on-chain only as salted commitments.
// State machine and dispute rules: docs/decisions/004-state-machine.md
import test_usdcx_stablecoin.aleo;

// Status codes
// 1 CREATED, 2 FUNDED, 3 RELEASED, 4 REFUNDED (cancel in time), 5 DISPUTED,
// 6 OPERATOR_CONFIRMED (contest window running), 7 CANCELLED_LATE (penalty paid),
// 8 RESOLVED (arbiter decided; payouts claimable), 9 SETTLED (dispute fully paid)
struct Terms {
    amount: u128,
    deadline_cancel: u32,     // block height: free cancellation before this
    deadline_confirm: u32,    // block height: from this on anyone may release (if not disputed)
    contest_window: u32,      // blocks the traveler has to contest after operator confirms
    penalty_bps: u16,         // late-cancel penalty, paid to providers by the split
    split_commitment: field,  // BHP256(Split)
    arbiter_commitment: field // BHP256(Party{arbiter, salt}); agreed by funding
}

struct Booking {
    status: u8,
    terms: Terms,
    operator_commitment: field,
    traveler_commitment: field,
    operator_confirmed_at: u32,
}

struct Resolution {
    refund_bps: u16,
    providers_paid: bool,
    traveler_paid: bool,
}

// Split among 3 recipients in basis points; r3 (platform) gets the rounding remainder.
struct Split {
    r1: address,
    r2: address,
    r3: address,
    bps1: u16,
    bps2: u16,
    bps3: u16,
    salt: field,
}

struct Party {
    who: address,
    salt: field,
}

program booking_escrow.aleo {
    // Private income receipt minted by THIS program on every payout (ADR 005, option B).
    record IncomeReceipt {
        owner: address,
        amount: u128,
        from_height: u32,
        to_height: u32,
        count: u32,
    }
    // Sent to a verifier (bank): proves "earned >= min_total between heights", nothing else.
    record IncomeAttestation {
        owner: address,
        holder_commitment: field,
        min_total: u128,
        from_height: u32,
        to_height: u32,
    }

    mapping bookings: field => Booking;
    mapping resolutions: field => Resolution;

    @noupgrade
    constructor() {}

    // Operator publishes a booking. Only commitments go on-chain.
    fn create_booking(public booking_id: field, public terms: Terms, operator_salt: field) -> Final {
        assert(terms.amount > 0u128);
        assert(terms.deadline_cancel <= terms.deadline_confirm);
        assert(terms.penalty_bps <= 10000u16);
        let op: field = BHP256::hash_to_field(Party { who: std::ctx::signer(), salt: operator_salt });
        return final { finalize_create(booking_id, terms, op); };
    }

    // Traveler funds from a private Token record. Needs freeze-list non-inclusion proofs (Sealance).
    fn fund_booking(
        public booking_id: field,
        public amount: u128,
        token: test_usdcx_stablecoin.aleo::Token,
        proofs: [test_usdcx_stablecoin.aleo::MerkleProof; 2],
        traveler_salt: field,
    ) -> (test_usdcx_stablecoin.aleo::Token, Final) {
        let tr: field = BHP256::hash_to_field(Party { who: std::ctx::signer(), salt: traveler_salt });
        let (cr, change, f): (test_usdcx_stablecoin.aleo::ComplianceRecord, test_usdcx_stablecoin.aleo::Token, Final) =
            test_usdcx_stablecoin.aleo::transfer_private_to_public(std::ctx::addr(), amount, token, proofs);
        return (change, final { finalize_fund(f, booking_id, amount, tr); });
    }

    // Operator says the service happened; the traveler then has `contest_window` blocks to dispute.
    fn operator_confirm(public booking_id: field, operator_salt: field) -> Final {
        let op: field = BHP256::hash_to_field(Party { who: std::ctx::signer(), salt: operator_salt });
        return final { finalize_operator_confirm(booking_id, op); };
    }

    // Traveler confirms: atomic 3-way split, paid as private records.
    fn confirm_and_release(public booking_id: field, public amount: u128, split: Split, traveler_salt: field, public at_height: u32) -> (IncomeReceipt, IncomeReceipt, IncomeReceipt, Final) {
        let tr: field = BHP256::hash_to_field(Party { who: std::ctx::signer(), salt: traveler_salt });
        let sc: field = BHP256::hash_to_field(split);
        let (a1, a2, a3): (u128, u128, u128) = split_amounts(amount, split.bps1, split.bps2, split.bps3);
        let (c1, t1, f1): (test_usdcx_stablecoin.aleo::ComplianceRecord, test_usdcx_stablecoin.aleo::Token, Final) =
            test_usdcx_stablecoin.aleo::transfer_public_to_private(split.r1, a1);
        let (c2, t2, f2): (test_usdcx_stablecoin.aleo::ComplianceRecord, test_usdcx_stablecoin.aleo::Token, Final) =
            test_usdcx_stablecoin.aleo::transfer_public_to_private(split.r2, a2);
        let (c3, t3, f3): (test_usdcx_stablecoin.aleo::ComplianceRecord, test_usdcx_stablecoin.aleo::Token, Final) =
            test_usdcx_stablecoin.aleo::transfer_public_to_private(split.r3, a3);
        let i1: IncomeReceipt = IncomeReceipt { owner: split.r1, amount: a1, from_height: at_height, to_height: at_height, count: 1u32 };
        let i2: IncomeReceipt = IncomeReceipt { owner: split.r2, amount: a2, from_height: at_height, to_height: at_height, count: 1u32 };
        let i3: IncomeReceipt = IncomeReceipt { owner: split.r3, amount: a3, from_height: at_height, to_height: at_height, count: 1u32 };
        return (i1, i2, i3, final { finalize_release(f1, f2, f3, booking_id, amount, sc, tr, 0u8, at_height); });
    }

    // Anyone (keeper) may release: mode 1 = deadline_confirm passed, mode 2 = contest window over.
    // No authority: the contract checks heights and the split commitment.
    fn release_permissionless(public booking_id: field, public amount: u128, split: Split, public mode: u8, public at_height: u32) -> (IncomeReceipt, IncomeReceipt, IncomeReceipt, Final) {
        assert(mode == 1u8 || mode == 2u8);
        let sc: field = BHP256::hash_to_field(split);
        let (a1, a2, a3): (u128, u128, u128) = split_amounts(amount, split.bps1, split.bps2, split.bps3);
        let (c1, t1, f1): (test_usdcx_stablecoin.aleo::ComplianceRecord, test_usdcx_stablecoin.aleo::Token, Final) =
            test_usdcx_stablecoin.aleo::transfer_public_to_private(split.r1, a1);
        let (c2, t2, f2): (test_usdcx_stablecoin.aleo::ComplianceRecord, test_usdcx_stablecoin.aleo::Token, Final) =
            test_usdcx_stablecoin.aleo::transfer_public_to_private(split.r2, a2);
        let (c3, t3, f3): (test_usdcx_stablecoin.aleo::ComplianceRecord, test_usdcx_stablecoin.aleo::Token, Final) =
            test_usdcx_stablecoin.aleo::transfer_public_to_private(split.r3, a3);
        let i1: IncomeReceipt = IncomeReceipt { owner: split.r1, amount: a1, from_height: at_height, to_height: at_height, count: 1u32 };
        let i2: IncomeReceipt = IncomeReceipt { owner: split.r2, amount: a2, from_height: at_height, to_height: at_height, count: 1u32 };
        let i3: IncomeReceipt = IncomeReceipt { owner: split.r3, amount: a3, from_height: at_height, to_height: at_height, count: 1u32 };
        return (i1, i2, i3, final { finalize_release(f1, f2, f3, booking_id, amount, sc, 0field, mode, at_height); });
    }

    // Traveler cancels before deadline_cancel: full refund to a private record.
    fn cancel_booking(public booking_id: field, public amount: u128, traveler_salt: field) -> Final {
        let me: address = std::ctx::signer();
        let tr: field = BHP256::hash_to_field(Party { who: me, salt: traveler_salt });
        let (cr, tok, f): (test_usdcx_stablecoin.aleo::ComplianceRecord, test_usdcx_stablecoin.aleo::Token, Final) =
            test_usdcx_stablecoin.aleo::transfer_public_to_private(me, amount);
        return final { finalize_cancel(f, booking_id, amount, tr); };
    }

    // Traveler cancels late (after deadline_cancel, before deadline_confirm):
    // penalty_bps of the amount goes to providers by the split, the rest back to the traveler.
    fn cancel_late(public booking_id: field, public amount: u128, public penalty_bps: u16, split: Split, traveler_salt: field) -> Final {
        let me: address = std::ctx::signer();
        let tr: field = BHP256::hash_to_field(Party { who: me, salt: traveler_salt });
        let sc: field = BHP256::hash_to_field(split);
        let penalty: u128 = amount * (penalty_bps as u128) / 10000u128; // floor: favors traveler
        let (a1, a2, a3): (u128, u128, u128) = split_amounts(penalty, split.bps1, split.bps2, split.bps3);
        let (c0, t0, f0): (test_usdcx_stablecoin.aleo::ComplianceRecord, test_usdcx_stablecoin.aleo::Token, Final) =
            test_usdcx_stablecoin.aleo::transfer_public_to_private(me, amount - penalty);
        let (c1, t1, f1): (test_usdcx_stablecoin.aleo::ComplianceRecord, test_usdcx_stablecoin.aleo::Token, Final) =
            test_usdcx_stablecoin.aleo::transfer_public_to_private(split.r1, a1);
        let (c2, t2, f2): (test_usdcx_stablecoin.aleo::ComplianceRecord, test_usdcx_stablecoin.aleo::Token, Final) =
            test_usdcx_stablecoin.aleo::transfer_public_to_private(split.r2, a2);
        let (c3, t3, f3): (test_usdcx_stablecoin.aleo::ComplianceRecord, test_usdcx_stablecoin.aleo::Token, Final) =
            test_usdcx_stablecoin.aleo::transfer_public_to_private(split.r3, a3);
        return final { finalize_cancel_late(f0, f1, f2, f3, booking_id, amount, penalty_bps, sc, tr); };
    }

    // Traveler opens a dispute once: while FUNDED (before deadline_confirm) or during the contest window.
    fn open_dispute(public booking_id: field, traveler_salt: field) -> Final {
        let tr: field = BHP256::hash_to_field(Party { who: std::ctx::signer(), salt: traveler_salt });
        return final { finalize_dispute(booking_id, tr); };
    }

    // The arbiter agreed at creation decides what share goes back to the traveler.
    // It moves no funds itself: payouts are claimed with the two functions below.
    fn resolve_dispute(public booking_id: field, public refund_bps: u16, arbiter_salt: field) -> Final {
        assert(refund_bps <= 10000u16);
        let ar: field = BHP256::hash_to_field(Party { who: std::ctx::signer(), salt: arbiter_salt });
        return final { finalize_resolve(booking_id, refund_bps, ar, false); };
    }

    // Liveness: dispute unresolved for `contest_window` blocks after deadline_confirm -> 50/50 by default.
    fn resolve_dispute_timeout(public booking_id: field) -> Final {
        return final { finalize_resolve(booking_id, 5000u16, 0field, true); };
    }

    // After RESOLVED: anyone pays the providers' share by the committed split.
    fn settle_providers(public booking_id: field, public amount: u128, public refund_bps: u16, split: Split) -> Final {
        let sc: field = BHP256::hash_to_field(split);
        let refund: u128 = amount * (refund_bps as u128) / 10000u128;
        let (a1, a2, a3): (u128, u128, u128) = split_amounts(amount - refund, split.bps1, split.bps2, split.bps3);
        let (c1, t1, f1): (test_usdcx_stablecoin.aleo::ComplianceRecord, test_usdcx_stablecoin.aleo::Token, Final) =
            test_usdcx_stablecoin.aleo::transfer_public_to_private(split.r1, a1);
        let (c2, t2, f2): (test_usdcx_stablecoin.aleo::ComplianceRecord, test_usdcx_stablecoin.aleo::Token, Final) =
            test_usdcx_stablecoin.aleo::transfer_public_to_private(split.r2, a2);
        let (c3, t3, f3): (test_usdcx_stablecoin.aleo::ComplianceRecord, test_usdcx_stablecoin.aleo::Token, Final) =
            test_usdcx_stablecoin.aleo::transfer_public_to_private(split.r3, a3);
        return final { finalize_settle_providers(f1, f2, f3, booking_id, amount, refund_bps, sc); };
    }

    // After RESOLVED: the traveler claims the refund share to a private record.
    fn claim_refund(public booking_id: field, public amount: u128, public refund_bps: u16, traveler_salt: field) -> Final {
        let me: address = std::ctx::signer();
        let tr: field = BHP256::hash_to_field(Party { who: me, salt: traveler_salt });
        let refund: u128 = amount * (refund_bps as u128) / 10000u128;
        let (cr, tok, f): (test_usdcx_stablecoin.aleo::ComplianceRecord, test_usdcx_stablecoin.aleo::Token, Final) =
            test_usdcx_stablecoin.aleo::transfer_public_to_private(me, refund);
        return final { finalize_claim_refund(f, booking_id, amount, refund_bps, tr); };
    }

    fn merge_receipts(a: IncomeReceipt, b: IncomeReceipt) -> IncomeReceipt {
        let lo: u32 = a.from_height < b.from_height ? a.from_height : b.from_height;
        let hi: u32 = a.to_height > b.to_height ? a.to_height : b.to_height;
        return IncomeReceipt { owner: a.owner, amount: a.amount + b.amount, from_height: lo, to_height: hi, count: a.count + b.count };
    }

    fn attest_income(receipt: IncomeReceipt, verifier: address, min_total: u128, holder_salt: field) -> (IncomeReceipt, IncomeAttestation) {
        assert(receipt.amount >= min_total);
        let hc: field = BHP256::hash_to_field(Party { who: receipt.owner, salt: holder_salt });
        let att: IncomeAttestation = IncomeAttestation { owner: verifier, holder_commitment: hc, min_total: min_total,
            from_height: receipt.from_height, to_height: receipt.to_height };
        let back: IncomeReceipt = IncomeReceipt { owner: receipt.owner, amount: receipt.amount, from_height: receipt.from_height,
            to_height: receipt.to_height, count: receipt.count };
        return (back, att);
    }

    // Pure helper exposed for parity tests with packages/split-engine.
    fn preview_split(public amount: u128, public bps1: u16, public bps2: u16, public bps3: u16) -> (u128, u128, u128) {
        return split_amounts(amount, bps1, bps2, bps3);
    }
}

// Splits `amount` by basis points. Integer math, floors; remainder to r3. Never pays more than amount.
fn split_amounts(amount: u128, bps1: u16, bps2: u16, bps3: u16) -> (u128, u128, u128) {
    assert((bps1 as u32) + (bps2 as u32) + (bps3 as u32) == 10000u32);
    let a1: u128 = amount * (bps1 as u128) / 10000u128;
    let a2: u128 = amount * (bps2 as u128) / 10000u128;
    let a3: u128 = amount - a1 - a2;
    return (a1, a2, a3);
}

fn with_status(b: Booking, s: u8) -> Booking {
    return Booking {
        status: s, terms: b.terms, operator_commitment: b.operator_commitment,
        traveler_commitment: b.traveler_commitment, operator_confirmed_at: b.operator_confirmed_at,
    };
}

final fn finalize_create(id: field, terms: Terms, op: field) {
    assert(!bookings.contains(id));
    assert(std::ctx::block_height() < terms.deadline_cancel);
    bookings.set(id, Booking { status: 1u8, terms: terms, operator_commitment: op, traveler_commitment: 0field, operator_confirmed_at: 0u32 });
}

final fn finalize_fund(f: Final, id: field, amount: u128, tr: field) {
    let b: Booking = bookings.get(id);
    assert(b.status == 1u8);
    assert(b.terms.amount == amount);
    assert(std::ctx::block_height() < b.terms.deadline_cancel);
    bookings.set(id, Booking { status: 2u8, terms: b.terms, operator_commitment: b.operator_commitment, traveler_commitment: tr, operator_confirmed_at: 0u32 });
    f.run();
}

final fn finalize_operator_confirm(id: field, op: field) {
    let b: Booking = bookings.get(id);
    assert(b.status == 2u8);
    assert(b.operator_commitment == op);
    bookings.set(id, Booking { status: 6u8, terms: b.terms, operator_commitment: b.operator_commitment, traveler_commitment: b.traveler_commitment, operator_confirmed_at: std::ctx::block_height() });
}

// mode 0: traveler confirms (FUNDED or OPERATOR_CONFIRMED)
// mode 1: anyone, after deadline_confirm (FUNDED or OPERATOR_CONFIRMED)
// mode 2: anyone, contest window over (OPERATOR_CONFIRMED)
final fn finalize_release(f1: Final, f2: Final, f3: Final, id: field, amount: u128, sc: field, tr: field, mode: u8, at: u32) {
    let b: Booking = bookings.get(id);
    let h: u32 = std::ctx::block_height();
    assert(at <= h);
    assert(h - at <= 1000u32);
    assert(b.status == 2u8 || b.status == 6u8);
    assert(b.terms.amount == amount);
    assert(b.terms.split_commitment == sc);
    if mode == 0u8 {
        assert(b.traveler_commitment == tr);
    } else if mode == 1u8 {
        assert(h >= b.terms.deadline_confirm);
    } else {
        assert(b.status == 6u8);
        assert(h >= b.operator_confirmed_at + b.terms.contest_window);
    }
    bookings.set(id, with_status(b, 3u8));
    f1.run();
    f2.run();
    f3.run();
}

final fn finalize_cancel(f: Final, id: field, amount: u128, tr: field) {
    let b: Booking = bookings.get(id);
    assert(b.status == 2u8);
    assert(b.terms.amount == amount);
    assert(b.traveler_commitment == tr);
    assert(std::ctx::block_height() < b.terms.deadline_cancel);
    bookings.set(id, with_status(b, 4u8));
    f.run();
}

final fn finalize_cancel_late(f0: Final, f1: Final, f2: Final, f3: Final, id: field, amount: u128, pbps: u16, sc: field, tr: field) {
    let b: Booking = bookings.get(id);
    let h: u32 = std::ctx::block_height();
    assert(b.status == 2u8);
    assert(b.terms.amount == amount);
    assert(b.terms.penalty_bps == pbps);
    assert(b.terms.split_commitment == sc);
    assert(b.traveler_commitment == tr);
    assert(h >= b.terms.deadline_cancel);
    assert(h < b.terms.deadline_confirm);
    bookings.set(id, with_status(b, 7u8));
    f0.run();
    f1.run();
    f2.run();
    f3.run();
}

final fn finalize_dispute(id: field, tr: field) {
    let b: Booking = bookings.get(id);
    let h: u32 = std::ctx::block_height();
    assert(b.traveler_commitment == tr);
    if b.status == 2u8 {
        assert(h < b.terms.deadline_confirm);
    } else {
        assert(b.status == 6u8);
        assert(h < b.operator_confirmed_at + b.terms.contest_window);
    }
    bookings.set(id, with_status(b, 5u8));
}

final fn finalize_resolve(id: field, refund_bps: u16, ar: field, by_timeout: bool) {
    let b: Booking = bookings.get(id);
    assert(b.status == 5u8);
    if by_timeout {
        assert(std::ctx::block_height() >= b.terms.deadline_confirm + b.terms.contest_window);
    } else {
        assert(b.terms.arbiter_commitment != 0field);
        assert(b.terms.arbiter_commitment == ar);
    }
    bookings.set(id, with_status(b, 8u8));
    resolutions.set(id, Resolution { refund_bps: refund_bps, providers_paid: false, traveler_paid: false });
}

final fn finalize_settle_providers(f1: Final, f2: Final, f3: Final, id: field, amount: u128, refund_bps: u16, sc: field) {
    let b: Booking = bookings.get(id);
    let r: Resolution = resolutions.get(id);
    assert(b.status == 8u8);
    assert(b.terms.amount == amount);
    assert(b.terms.split_commitment == sc);
    assert(r.refund_bps == refund_bps);
    assert(!r.providers_paid);
    resolutions.set(id, Resolution { refund_bps: r.refund_bps, providers_paid: true, traveler_paid: r.traveler_paid });
    if r.traveler_paid {
        bookings.set(id, with_status(b, 9u8));
    }
    f1.run();
    f2.run();
    f3.run();
}

final fn finalize_claim_refund(f: Final, id: field, amount: u128, refund_bps: u16, tr: field) {
    let b: Booking = bookings.get(id);
    let r: Resolution = resolutions.get(id);
    assert(b.status == 8u8);
    assert(b.terms.amount == amount);
    assert(b.traveler_commitment == tr);
    assert(r.refund_bps == refund_bps);
    assert(!r.traveler_paid);
    resolutions.set(id, Resolution { refund_bps: r.refund_bps, providers_paid: r.providers_paid, traveler_paid: true });
    if r.providers_paid {
        bookings.set(id, with_status(b, 9u8));
    }
    f.run();
}
