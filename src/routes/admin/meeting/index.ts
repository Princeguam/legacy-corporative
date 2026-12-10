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
} from "../..../../../../constants/index.js";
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
} from "../../../utilites/index.js";
import humps from "humps";
import { auth } from "../../../middleware/auth.js";
import {
    createMeeting,
    type MeetingPayload,
} from "../../../utilites/google/meeting.js";
import { addHours } from "date-fns";
import AdminMeetingIDRoute from "./[meetingId]/index.js";

const AdminMeetingRoute = express.Router();

type ArrangeBy = "title" | "meetingUrl" | "created";

type ArrangeOrder = "asc" | "desc";
type ErrorTypeValue = (typeof ErrorType)[keyof typeof ErrorType];

type DeleteMeetingsResult = Prisma.BatchPayload | { errorType: ErrorTypeValue };

interface MeetingRequestBody {
    title: string;
    description: string | null;
    heldAt: string;
}

AdminMeetingRoute.get(
    "/all",
    asyncHandler(async (req: Request, res: Response) => {
        let userId = req.store.get(kUserIdStoreKey);
        let userRole = req.store.get(kUserRoleStoreKey);

        let url = new URL(req.url || String(), `http://${req.headers.host}`);

        let search = url.searchParams.get("search") || kDefaultSearchQuery;

        let page = Number(url.searchParams.get("page") ?? kDefaultQueryPage);
        page = !isNaN(page) ? page : kDefaultQueryPage;

        let count = Number(url.searchParams.get("count") ?? kDefaultQueryCount);
        count = !isNaN(count) ? count : kDefaultQueryCount;
        count = Math.min(Math.max(0, count), kDefaultMaxQueryCount);

        let getAllRecord =
            url.searchParams.get("all") && parseBoolean(req.query.all);

        let from = parseDateRangeValue(String(req.query.from));
        let to = parseDateRangeValue(String(req.query.to), true);
        if (from && to && from > to) {
            from = undefined;
            to = undefined;
        }

        let searchOrderBy: ArrangeBy = "created";
        if (url.searchParams.has("by")) {
            let searchParamValue = url.searchParams.get("by") || "";
            searchOrderBy = ["title", "meetingUrl"].includes(searchParamValue)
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

        let whereClause: Prisma.MeetingsFindManyArgs["where"] = {};

        if (from || to) {
            whereClause.heldAt = {};
            if (from) whereClause.heldAt.gte = from;
            if (to) whereClause.heldAt.lte = to;
        }

        if (search) {
            whereClause.OR = [
                {
                    title: {
                        contains: search,
                        mode: "insensitive",
                    },
                },
            ];
        }

        let [totalItems, meetings] = await prismaClient.$transaction([
            prismaClient.meetings.count({ where: whereClause }),
            prismaClient.meetings.findMany({
                where: whereClause,
                ...(!getAllRecord && {
                    skip: getSkippedPrismaValue(page, count),
                    take: count,
                }),
                orderBy,
                select: $Types.meetings,
            }),
        ]);

        let pageData = humps.camelizeKeys(
            meetings.map(({ attendance, ...otherData }) => ({
                ...otherData,
            })),
        );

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

AdminMeetingRoute.get(
    "/stats",
    asyncHandler(async (req: Request, res: Response) => {
        let userId = req.store.get(kUserIdStoreKey);
        let userRole = req.store.get(kUserRoleStoreKey);
    }),
);

AdminMeetingRoute.post(
    "/",
    asyncHandler(async (req: Request, res: Response) => {
        let userId = req.store.get(kUserIdStoreKey);
        let userRole = req.store.get(kUserRoleStoreKey);

        let body: MeetingRequestBody = req.body;

        if (!body.title) {
            let { statusCode, message, errorCode } = HandleServerError(
                ErrorType.MeetingTitleMissing,
            );
            res.status(statusCode).json(
                sendResponse(false, message, undefined, errorCode),
            );
            return;
        }

        if (!body.heldAt) {
            let { statusCode, message, errorCode } = HandleServerError(
                ErrorType.MeetingStartDateMissing,
            );
            res.status(statusCode).json(
                sendResponse(false, message, undefined, errorCode),
            );
            return;
        }

        if (typeof body.heldAt !== "string" || !isValidDate(body.heldAt)) {
            let { statusCode, message, errorCode } = HandleServerError(
                ErrorType.InvalidInput,
            );
            res.status(statusCode).json(
                sendResponse(false, message, undefined, errorCode),
            );
            return;
        }

        let startDate = new Date(body.heldAt).toISOString();
        let endDate = addHours(startDate, 2).toISOString();
        let description =
            body.description || `${body.title} meeting between members`;

        let attendees = await prismaClient.users.findMany({
            where: {
                isActive: true,
                isDeleted: false,
                id: { in: [1, 10] },
            },
            select: { email: true },
        });
        let googleMeeting;
        try {
            let refreshToken = process.env.GOOGLE_OAUTH_REFRESH_TOKEN;
            if (!refreshToken) {
                throw new Error("ENV NOT LOADED");
            }

            let payload: MeetingPayload = {
                title: body.title,
                description: description,
                startAt: startDate,
                endAt: endDate,
                attendees: attendees,
            };
            googleMeeting = await createMeeting(refreshToken, payload);

            if (googleMeeting.status !== "confirmed") {
                throw new Error();
            }
        } catch (err: any) {
            console.error(err);

            const status = err.response?.status ?? err.code;
            const message = err.response?.data?.error?.message ?? err.message;

            if (
                message === "invalid_grant" ||
                err.response?.data?.error === "invalid_grant"
            ) {
                let { statusCode, message, errorCode } = HandleServerError(
                    ErrorType.GoogleAuthDisconnected,
                );
                res.status(statusCode).json(
                    sendResponse(false, message, undefined, errorCode),
                );
                return;
            }
        }

        if (!googleMeeting) {
            let { statusCode, message, errorCode } = HandleServerError(
                ErrorType.GoogleAuthDisconnected,
            );
            res.status(statusCode).json(
                sendResponse(false, message, undefined, errorCode),
            );
            return;
        }

        let newMeeting = await prismaClient.meetings.create({
            data: {
                createdById: userId,
                title: body.title,
                description: description,
                googlemeetsId: googleMeeting.eventId,
                heldAt: startDate,
                meetingUrl: googleMeeting.meetingUrl,
            },
            select: $Types.meetings,
        });

        res.status(200).json(
            sendResponse(
                true,
                kDefaultSuccessMessage,
                humps.camelizeKeys(newMeeting),
                undefined,
            ),
        );
    }),
);

AdminMeetingRoute.delete(
    "/",
    asyncHandler(async (req: Request, res: Response) => {
        let userId = req.store.get(kUserIdStoreKey);
        let userRole = req.store.get(kUserRoleStoreKey);

        let body = req.body || {};

        body.meetingIds = body.meetingIds || [];

        let transact: DeleteMeetingsResult;
        try {
            transact = await prismaClient.$transaction(
                async (tx) => {
                    let deleted = await tx.meetings.deleteMany({
                        where: {
                            id: {
                                in: body.meetingIds,
                            },
                            attendance: {
                                none: {},
                            },
                        },
                    });

                    if (deleted.count !== body.meetingIds.length) {
                        return { errorType: ErrorType.MeetingDeleteConflict };
                    }
                    return deleted;
                },

                { isolationLevel: "Serializable" },
            );
        } catch (err: any) {
            if (err.code === "P2016") {
                transact = {
                    errorType: ErrorType.MeetingDeleteConflict,
                };
            } else {
                throw err;
            }
        }

        if ("errorType" in transact) {
            const { statusCode, message, errorCode } = HandleServerError(
                transact.errorType,
            );
            res.status(statusCode).json(
                sendResponse(false, message, undefined, errorCode),
            );
            return;
        }

        res.status(200).json(
            sendResponse(true, kDefaultSuccessMessage, transact, undefined),
        );
    }),
);

AdminMeetingRoute.use("/", AdminMeetingIDRoute);

export default AdminMeetingRoute;
