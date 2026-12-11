import express, { type Response, type Request } from "express";
import asyncHandler from "express-async-handler";
import {
    kDefaultSuccessMessage,
    kUserIdStoreKey,
    kUserRoleStoreKey,
    HandleServerError,
    ErrorType,
    $Types,
    kDefaultQueryPage,
    kDefaultQueryCount,
    kDefaultSearchQuery,
    kDefaultMaxQueryCount,
    $Enums,
    kDefaultAllQueryPage,
    kNotificationTitle,
    kNairaSymbol,
    kBrandLogo,
    kBrandLogoWatermark,
} from "../../../../constants/index.js";
import {
    sendResponse,
    prismaClient,
    parseBoolean,
    getSkippedPrismaValue,
    Prisma,
    parseMoneyAmount,
    parseDateRangeValue,
    parseEnumList,
    toId,
    formatKoboToNaira,
    sendEmail,
} from "../../../../utilites/index.js";
import humps from "humps";
import { createReceiptEmail } from "../../../../constants/templates/receipt-email.js";

const AdminTransactionIDRoute = express.Router();

AdminTransactionIDRoute.get(
    "/:transactionId",
    asyncHandler(async (req: Request, res: Response) => {
        let userId = req.store.get(kUserIdStoreKey);
        let transactionId = toId(req.params.transactionId);

        if (!transactionId) {
            let { statusCode, message, errorCode } = HandleServerError(
                ErrorType.PaymentIDMissing,
            );
            res.status(statusCode).json(
                sendResponse(false, message, undefined, errorCode),
            );
            return;
        }

        let transaction = await prismaClient.paymentTransactions.findFirst({
            where: {
                id: transactionId,
            },
            select: $Types.paymentTransactions,
        });

        if (!transaction) {
            let { statusCode, message, errorCode } = HandleServerError(
                ErrorType.PaymentNotFound,
            );
            res.status(statusCode).json(
                sendResponse(false, message, undefined, errorCode),
            );
            return;
        }

        res.status(200).json(
            sendResponse(
                true,
                kDefaultSuccessMessage,
                humps.camelizeKeys(transaction),
                undefined,
            ),
        );
    }),
);

AdminTransactionIDRoute.put(
    "/:transactionId",
    asyncHandler(async (req: Request, res: Response) => {
        let userId = req.store.get(kUserIdStoreKey);
        let transactionId = toId(req.params.transactionId);
        let now = new Date();

        let body = req.body;

        if (!transactionId) {
            let { statusCode, message, errorCode } = HandleServerError(
                ErrorType.PaymentIDMissing,
            );
            res.status(statusCode).json(
                sendResponse(false, message, undefined, errorCode),
            );
            return;
        }

        let transaction = await prismaClient.paymentTransactions.findFirst({
            where: {
                id: transactionId,
            },
            select: $Types.paymentTransactions,
        });

        if (!transaction) {
            let { statusCode, message, errorCode } = HandleServerError(
                ErrorType.PaymentNotFound,
            );
            res.status(statusCode).json(
                sendResponse(false, message, undefined, errorCode),
            );
            return;
        }

        let isAccepted = parseBoolean(body.isAccepted) ? true : false;
        let transact = await prismaClient.$transaction(async (tx) => {
            let updated = await tx.paymentTransactions.update({
                where: {
                    id: transactionId,
                },
                data: {
                    status: isAccepted
                        ? $Enums.TransactionStatus.CONFIRMED
                        : $Enums.TransactionStatus.REJECTED,
                    reviewedById: userId,
                    reviewedAt: now,
                },
                select: $Types.paymentTransactions,
            });

            await tx.notifications.create({
                data: {
                    userId: transaction.userId,
                    type: isAccepted
                        ? $Enums.NotificationType.Deposit_Approved
                        : $Enums.NotificationType.Deposit_Rejected,
                    title: isAccepted
                        ? kNotificationTitle.Transaction.DepositApproved
                        : kNotificationTitle.Transaction.DepositRejected,
                    body: `Your deposit of ${formatKoboToNaira(updated.amount)} has been ${isAccepted ? "accepted" : "rejected"}`,
                },
            });

            return updated;
        });

        let message;
        if (isAccepted) {
            message = createReceiptEmail(
                {
                    to: transact.depositedBy.email,
                    recipientName:
                        transact.depositedBy.fullName ??
                        `${transact.depositedBy.firstName} ${transact.depositedBy.lastName} ${transact.depositedBy.middleName}`,
                    transaction: {
                        type: "Contribution",
                        status: "Completed",
                        receiptNumber: `LGX-${new Date().getUTCFullYear()}-${transact.id}`,
                        amountMinor: transact.amount,
                        period: transact.period,
                        paidOn: transact.depositedAt ?? transact.created,
                        reviewedAt: transact.reviewedAt ?? new Date(),
                        reviewedBy:
                            transact.reviewedBy?.fullName ??
                            `${transact.reviewedBy?.firstName} ${transact.reviewedBy?.lastName} ${transact.reviewedBy?.middleName}`,
                        bankName: transact.bankAccount.bankName,
                        bankAccountNumber: transact.bankAccount.accountNumber,
                        description: transact.note ?? "",
                    },
                },
                {
                    images: {
                        logo: kBrandLogo,
                        watermark: kBrandLogoWatermark,
                    },
                },
            );
        } else {
            message = createReceiptEmail(
                {
                    to: transact.depositedBy.email,
                    recipientName:
                        transact.depositedBy.fullName ??
                        `${transact.depositedBy.firstName} ${transact.depositedBy.lastName} ${transact.depositedBy.middleName}`,
                    transaction: {
                        type: "Contribution",
                        status: "Rejected",
                        amountMinor: transact.amount,
                        period: transact.period,
                        paidOn: transact.depositedAt ?? transact.created,
                        reviewedAt: transact.reviewedAt ?? new Date(),
                        reviewedBy:
                            transact.reviewedBy?.fullName ??
                            `${transact.reviewedBy?.firstName} ${transact.reviewedBy?.lastName} ${transact.reviewedBy?.middleName}`,
                        rejectionReason:
                            "The payment could not be verified. if you think it is a mistake, contact the admin",
                        bankName: transact.bankAccount.bankName,
                        bankAccountNumber: transact.bankAccount.accountNumber,
                        description: transact.note ?? "",
                    },
                },
                {
                    images: {
                        logo: kBrandLogo,
                        watermark: kBrandLogoWatermark,
                    },
                },
            );
        }

        console.log("Got Here!!");

        sendEmail(message.to, message.subject, message.html);

        res.status(200).json(
            sendResponse(
                true,
                kDefaultSuccessMessage,
                humps.camelizeKeys(transact),
                undefined,
            ),
        );
    }),
);

export default AdminTransactionIDRoute;
