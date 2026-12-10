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
} from "../..../../../../../../constants/index.js";
import {
    sendResponse,
    prismaClient,
    generatJwtToken,
    parseBoolean,
    getSkippedPrismaValue,
    Prisma,
    parseMoneyAmount,
    toId,
    parseDateRangeValue,
    parseEnumList,
    isValidDate,
} from "../../../../../utilites/index.js";
import humps from "humps";
import { addHours } from "date-fns";
import { logger } from "../../../../../utilites/logger.js";

const AdminMeetingIDAttendanceRoute = express.Router();

type ArrangeBy = "fullName" | "email" | "phoneNo" | "created";

type ArrangeOrder = "asc" | "desc";

interface MeetingFinalizeRequestBody {
    chargeAmount: string;
    excludedUserIds: number[];
}

type ErrorTypeValue = (typeof ErrorType)[keyof typeof ErrorType];

type MeetingSelected =
    | Prisma.MeetingsGetPayload<{ select: typeof $Types.meetings }>
    | { errorType: ErrorTypeValue };

type MeetingResult = MeetingSelected | null | { errorType: ErrorTypeValue };

AdminMeetingIDAttendanceRoute.get(
    "/:meetingId/attendance/all",
    asyncHandler(async (req: Request, res: Response) => {
        let userId = req.store.get(kUserIdStoreKey);
        let userRole = req.store.get(kUserRoleStoreKey);
        let meetingId = toId(req.params.meetingId);

        if (!meetingId) {
            let { statusCode, message, errorCode } = HandleServerError(
                ErrorType.MeetingIDMissing,
            );
            res.status(statusCode).json(
                sendResponse(false, message, undefined, errorCode),
            );
            return;
        }

        let meeting = await prismaClient.meetings.findFirst({
            where: {
                id: meetingId,
            },
            select: $Types.meetings,
        });

        if (!meeting) {
            let { statusCode, message, errorCode } = HandleServerError(
                ErrorType.MeetingNotFound,
            );
            res.status(statusCode).json(
                sendResponse(false, message, undefined, errorCode),
            );
            return;
        }

        let url = new URL(req.url || String(), `http://${req.headers.host}`);

        let search = url.searchParams.get("search") || kDefaultSearchQuery;

        let page = Number(url.searchParams.get("page") ?? kDefaultQueryPage);
        page = !isNaN(page) ? page : kDefaultQueryPage;

        let count = Number(url.searchParams.get("count") ?? kDefaultQueryCount);
        count = !isNaN(count) ? count : kDefaultQueryCount;
        count = Math.min(Math.max(0, count), kDefaultMaxQueryCount);

        let getAllRecord =
            url.searchParams.get("all") && parseBoolean(req.query.all);

        let statuses = Object.values($Enums.AttendanceStatus);
        let selectedStatuses = parseEnumList(
            String(req.query.status),
            statuses,
        );

        let searchOrderBy: ArrangeBy = "created";
        if (url.searchParams.has("by")) {
            let searchParamValue = url.searchParams.get("by") || "";
            searchOrderBy = ["fullName", "email", "phoneNo"].includes(
                searchParamValue,
            )
                ? (searchParamValue as ArrangeBy)
                : "created";
        }

        let searchOrder: ArrangeOrder = "desc";
        if (url.searchParams.has("order")) {
            let searchParamValue = url.searchParams.get("order") || "";
            searchOrder = ["asc", "desc"].includes(searchParamValue)
                ? (searchParamValue as ArrangeOrder)
                : "desc";
        }

        let orderBy = {
            [searchOrderBy]: searchOrder,
        };

        let whereClause: Prisma.UsersFindManyArgs["where"] = {
            isActive: true,
            isDeleted: false,
            attendance: {
                some: {
                    meetingId: meetingId,
                },
            },
        };

        if (selectedStatuses.length > 0) {
            whereClause.attendance = {
                some: { status: { in: selectedStatuses } },
            };
        }

        if (search) {
            let matchingStatuses = statuses.filter((status) =>
                status.toLowerCase().includes(search.toLowerCase()),
            );
            whereClause.OR = [
                {
                    fullName: {
                        contains: search,
                        mode: "insensitive",
                    },
                },
                {
                    email: {
                        contains: search,
                        mode: "insensitive",
                    },
                },
                {
                    phoneNo: {
                        contains: search,
                        mode: "insensitive",
                    },
                },
            ];

            if (matchingStatuses.length > 0) {
                whereClause.OR.push({
                    attendance: { some: { status: { in: matchingStatuses } } },
                });
            }
        }

        let [totalItems, users] = await prismaClient.$transaction([
            prismaClient.users.count({ where: whereClause }),
            prismaClient.users.findMany({
                where: whereClause,
                ...(!getAllRecord && {
                    skip: getSkippedPrismaValue(page, count),
                    take: count,
                }),
                orderBy,
                select: {
                    id: true,
                    fullName: true,
                    email: true,
                    phoneNo: true,
                    attendance: {
                        where: {
                            meetingId: meetingId,
                        },
                        select: {
                            id: true,
                            status: true,
                            joinedAt: true,
                            joinCount: true,
                            created: true,
                            updated: true,
                        },
                    },
                },
            }),
        ]);

        let pageData = humps.camelizeKeys(users);

        res.status(200).json(
            sendResponse(
                true,
                kDefaultSuccessMessage,
                {
                    page: !getAllRecord ? page : kDefaultAllQueryPage,
                    count: pageData.length,
                    totalPages: !getAllRecord
                        ? Math.ceil(totalItems / count)
                        : kDefaultAllQueryPage,
                    totalItems: totalItems,
                    pageData,
                },
                undefined,
            ),
        );
    }),
);

AdminMeetingIDAttendanceRoute.put(
    "/:meetingId/attendance/finalize",
    asyncHandler(async (req: Request, res: Response) => {
        let userId = req.store.get(kUserIdStoreKey);
        let meetingId = toId(req.params.meetingId);
        let now = new Date();

        let body: MeetingFinalizeRequestBody = req.body;

        if (!meetingId) {
            let { statusCode, message, errorCode } = HandleServerError(
                ErrorType.MeetingIDMissing,
            );
            res.status(statusCode).json(
                sendResponse(false, message, undefined, errorCode),
            );
            return;
        }

        let chargeSent =
            body.chargeAmount !== undefined &&
            body.chargeAmount !== null &&
            body.chargeAmount !== "";
        const chargeAmount = chargeSent
            ? parseMoneyAmount(body.chargeAmount)
            : null;

        if (chargeSent && chargeAmount === null) {
            let { statusCode, message, errorCode } = HandleServerError(
                ErrorType.InvalidInput,
            );
            res.status(statusCode).json(
                sendResponse(false, message, undefined, errorCode),
            );
            return;
        }

        let excluded = Array.isArray(body.excludedUserIds)
            ? body.excludedUserIds.filter((x: unknown) => Number.isInteger(x))
            : [];

        let transact: MeetingResult;

        try {
            transact = await prismaClient.$transaction(async (tx) => {
                let meeting = await tx.meetings.findFirst({
                    where: {
                        id: meetingId,
                    },
                    select: { id: true, heldAt: true, finializedAt: true },
                });

                if (!meeting) {
                    return {
                        errorType: ErrorType.MeetingNotFound,
                    };
                }

                if (meeting.finializedAt !== null) {
                    return {
                        errorType: ErrorType.MeetingAlreadyEnded,
                    };
                }

                let updated = await tx.meetings.updateMany({
                    where: {
                        id: meetingId,
                        finializedAt: null,
                    },
                    data: {
                        finializedAt: now,
                    },
                });

                let whereClause = {
                    attendance: {
                        none: {
                            meetingId: meetingId,
                        },
                    },
                    isActive: true,
                    isDeleted: false,
                    created: { lt: meeting.heldAt },
                };

                let excludedUsers = await tx.users.findMany({
                    where: {
                        id: { in: excluded },
                        ...whereClause,
                    },
                    select: { id: true },
                });

                await tx.attendance.createMany({
                    data: excludedUsers.map((e) => ({
                        meetingId: meetingId,
                        userId: e.id,
                        status: $Enums.AttendanceStatus.Excused,
                    })),
                    skipDuplicates: true,
                });

                let absentUsers = await tx.users.findMany({
                    where: whereClause,
                    select: { id: true },
                });

                await tx.attendance.createMany({
                    data: absentUsers.map((a) => ({
                        meetingId: meetingId,
                        userId: a.id,
                        status: $Enums.AttendanceStatus.Absent,
                    })),
                });

                if (chargeAmount !== null) {
                    await tx.charges.createMany({
                        data: absentUsers.map((a) => ({
                            userId: a.id,
                            reason: $Enums.ChargeReason.MISSED_MEETING,
                            status: $Enums.ChargeStatus.Active,
                            amount: chargeAmount,
                            description: "Failed to Attend meeting",
                            meetingId: meetingId,
                            issuedById: userId,
                        })),
                    });

                    await tx.notifications.createMany({
                        data: absentUsers.map((a) => ({
                            userId: a.id,
                            type: $Enums.NotificationType.Fine,
                            title: kNotificationTitle.Charges.ChargeCreated,
                            body: "You have been issued a charge for missing a scheduled meeting. Open the app to view the amount and payment details.",
                        })),
                    });

                    logger.log({
                        level: "info",
                        message: `Successfully Charges created for ${absentUsers.length} users`,
                    });
                }

                return await tx.meetings.findFirst({
                    where: {
                        id: meetingId,
                    },
                    select: $Types.meetings,
                });
            });
        } catch (err: any) {
            console.error(err);

            transact = { errorType: ErrorType.MeetingUpdateConflict };
        }

        if (transact && "errorType" in transact) {
            const { statusCode, message, errorCode } = HandleServerError(
                transact.errorType,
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
                humps.camelizeKeys(transact),
                undefined,
            ),
        );
    }),
);

export default AdminMeetingIDAttendanceRoute;
