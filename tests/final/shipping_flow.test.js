import { expect } from "chai";
import request from "supertest";
import bcrypt from "bcrypt";
import app from "../../src/app.js";
import { userModel } from "../../src/models/user.model.js";
import { productModel } from "../../src/models/product.model.js";
import { orderModel } from "../../src/models/order.model.js";
import { deliveryModel } from "../../src/models/delivery.model.js";
import {
    USER_ROLES,
    PRODUCT_STATUS,
    ORDER_STATUS,
    ORDER_PRIORITY,
    DELIVERY_STATUS,
    ERROR_DICTIONARY,
} from "../../src/constants/index.js";

// Comprobante PDF mínimo con cabecera válida (%PDF) para la carga con Multer.
const SAMPLE_PDF = Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF");
const PASSWORD = "Password123";

async function login(email) {
    const agent = request.agent(app);
    const res = await agent.post("/api/sessions/login").send({ email, password: PASSWORD });
    expect(res.status, `login de ${email}`).to.equal(200);
    return agent;
}

function futureIsoDate(days = 3) {
    const date = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
    date.setUTCMilliseconds(0);
    return date.toISOString();
}

describe("Entrega Final - Flujo principal de un envío", () => {
    let admin, client, driver, product;
    let adminAgent, clientAgent, driverAgent;

    beforeEach(async () => {
        await Promise.all([
            userModel.deleteMany({}),
            productModel.deleteMany({}),
            orderModel.deleteMany({}),
            deliveryModel.deleteMany({}),
        ]);
        const hash = await bcrypt.hash(PASSWORD, 10);
        [admin, client, driver] = await Promise.all([
            userModel.create({ first_name: "Ana", last_name: "Admin", email: "admin@final.test", password: hash, role: USER_ROLES.ADMIN }),
            userModel.create({ first_name: "Carla", last_name: "Cliente", email: "cliente@final.test", password: hash, role: USER_ROLES.USER }),
            userModel.create({ first_name: "Diego", last_name: "Driver", email: "driver@final.test", password: hash, role: USER_ROLES.DRIVER }),
        ]);
        product = await productModel.create({
            name: "Caja reforzada",
            description: "Caja para envíos",
            price: 10,
            stock: 50,
            status: PRODUCT_STATUS.AVAILABLE,
        });
        [adminAgent, clientAgent, driverAgent] = await Promise.all([
            login("admin@final.test"),
            login("cliente@final.test"),
            login("driver@final.test"),
        ]);
    });

    async function createOrderAndDelivery() {
        const orderRes = await clientAgent
            .post("/api/orders")
            .send({
                items: [{ product: String(product._id), quantity: 2 }],
                shipping_address: { street: "Av. Siempre Viva 742", city: "Rosario", zip_code: "S2000" },
                priority: ORDER_PRIORITY.MEDIUM,
            })
            .expect(201);
        const order = orderRes.body.payload;

        const deliveryRes = await adminAgent
            .post("/api/deliveries")
            .send({
                order: order._id,
                driver: String(driver._id),
                estimated_delivery_date: futureIsoDate(),
                delivery_notes: "Tocar timbre",
            })
            .expect(201);
        return { order, delivery: deliveryRes.body.payload };
    }

    it("crea un envío y lo actualiza hasta entregado, reflejando cada paso en el pedido y en el tracking", async () => {
        // 1. Creación: el cliente crea el pedido y el ADMIN lo asigna a un repartidor.
        const { order, delivery } = await createOrderAndDelivery();
        expect(order.status).to.equal(ORDER_STATUS.PENDING);
        expect(order.total_amount).to.equal(20);
        expect(delivery.status).to.equal(DELIVERY_STATUS.ASSIGNED);
        expect(delivery.tracking_code).to.match(/^TRK-[0-9a-f-]{36}$/);

        // 2. Tracking público (sin sesión) del envío recién creado.
        let tracking = await request(app).get(`/api/deliveries/tracking/${delivery.tracking_code}`).expect(200);
        expect(tracking.body.status).to.equal("success");
        expect(tracking.body.payload).to.include({
            tracking_code: delivery.tracking_code,
            status: DELIVERY_STATUS.ASSIGNED,
            order_status: ORDER_STATUS.PENDING,
            proofs_count: 0,
        });

        // 3. Actualización: el repartidor inicia el envío y el pedido pasa a en tránsito.
        const started = await driverAgent
            .patch(`/api/deliveries/${delivery._id}/status`)
            .send({ status: DELIVERY_STATUS.IN_PROGRESS })
            .expect(200);
        expect(started.body.payload.status).to.equal(DELIVERY_STATUS.IN_PROGRESS);
        expect((await orderModel.findById(order._id).lean()).status).to.equal(ORDER_STATUS.IN_TRANSIT);

        // 4. Carga del comprobante de entrega (Multer) con metadatos guardados en la base.
        const proofRes = await driverAgent
            .post(`/api/deliveries/${delivery._id}/proof`)
            .attach("proof", SAMPLE_PDF, "comprobante_entrega.pdf")
            .expect(200);
        expect(proofRes.body.payload.proof).to.include({ original_name: "comprobante_entrega.pdf", mimetype: "application/pdf" });
        const storedDelivery = await deliveryModel.findById(delivery._id).lean();
        expect(storedDelivery.proofs).to.have.lengthOf(1);

        // 5. Actualización final: el envío se completa y el pedido queda entregado.
        const completed = await driverAgent
            .patch(`/api/deliveries/${delivery._id}/status`)
            .send({ status: DELIVERY_STATUS.COMPLETED })
            .expect(200);
        expect(completed.body.payload.status).to.equal(DELIVERY_STATUS.COMPLETED);
        expect((await orderModel.findById(order._id).lean()).status).to.equal(ORDER_STATUS.DELIVERED);

        // 6. El tracking público refleja el estado final y el comprobante.
        tracking = await request(app).get(`/api/deliveries/tracking/${delivery.tracking_code}`).expect(200);
        expect(tracking.body.payload).to.include({
            status: DELIVERY_STATUS.COMPLETED,
            order_status: ORDER_STATUS.DELIVERED,
            proofs_count: 1,
        });

        // 7. El cliente dueño ve su envío completado.
        const clientView = await clientAgent.get(`/api/deliveries/${delivery._id}`).expect(200);
        expect(clientView.body.payload.status).to.equal(DELIVERY_STATUS.COMPLETED);
    });

    it("el tracking público no expone datos personales ni rutas de archivos", async () => {
        const { delivery } = await createOrderAndDelivery();
        const res = await request(app).get(`/api/deliveries/tracking/${delivery.tracking_code}`).expect(200);
        const body = JSON.stringify(res.body);

        expect(Object.keys(res.body.payload).sort()).to.deep.equal([
            "created_at",
            "estimated_delivery_date",
            "last_update",
            "order_status",
            "proofs_count",
            "status",
            "tracking_code",
        ]);
        for (const forbidden of ["cliente@final.test", "driver@final.test", "Av. Siempre Viva", "Carla", "Diego", "Tocar timbre", "password", "proofs/"]) {
            expect(body, `no debe incluir ${forbidden}`).to.not.include(forbidden);
        }
    });

    it("el tracking responde 404 ante un código inexistente y 400 ante un formato inválido", async () => {
        const notFound = await request(app).get("/api/deliveries/tracking/TRK-00000000-0000-0000-0000-000000000000").expect(404);
        expect(notFound.body).to.include({ status: "error", statusCode: 404 });
        expect(notFound.body.error.code).to.equal(ERROR_DICTIONARY.DELIVERY_NOT_FOUND.code);

        const invalid = await request(app).get("/api/deliveries/tracking/codigo-invalido").expect(400);
        expect(invalid.body.error.code).to.equal(ERROR_DICTIONARY.INVALID_INPUT_DATA.code);
    });

    it("rechaza actualizar un envío con una transición inválida y no modifica el pedido", async () => {
        const { order, delivery } = await createOrderAndDelivery();

        const skipped = await driverAgent
            .patch(`/api/deliveries/${delivery._id}/status`)
            .send({ status: DELIVERY_STATUS.COMPLETED })
            .expect(409);
        expect(skipped.body.error.code).to.equal(ERROR_DICTIONARY.DOMAIN_CONFLICT.code);

        const unknown = await driverAgent
            .patch(`/api/deliveries/${delivery._id}/status`)
            .send({ status: "teletransportado" })
            .expect(400);
        expect(unknown.body.error.code).to.equal(ERROR_DICTIONARY.INVALID_DOMAIN_STATE.code);

        expect((await orderModel.findById(order._id).lean()).status).to.equal(ORDER_STATUS.PENDING);
    });

    it("rechaza crear un envío si quien lo pide no es ADMIN y no lo persiste", async () => {
        const orderRes = await clientAgent
            .post("/api/orders")
            .send({
                items: [{ product: String(product._id), quantity: 1 }],
                shipping_address: { street: "Calle 1", city: "Córdoba", zip_code: "X5000" },
                priority: ORDER_PRIORITY.LOW,
            })
            .expect(201);

        const res = await clientAgent
            .post("/api/deliveries")
            .send({ order: orderRes.body.payload._id, driver: String(driver._id), estimated_delivery_date: futureIsoDate() })
            .expect(403);
        expect(res.body.error.code).to.equal(ERROR_DICTIONARY.INSUFFICIENT_PERMISSIONS.code);
        expect(await deliveryModel.countDocuments()).to.equal(0);
    });

    it("el health check y la documentación Swagger responden e incluyen el tracking", async () => {
        const health = await request(app).get("/api/health").expect(200);
        expect(health.body).to.include({ status: "ok", environment: "test" });

        await request(app).get("/api/docs/").expect(200).expect("Content-Type", /html/);
        const spec = await request(app).get("/api/docs/openapi.json").expect(200);
        expect(spec.body.paths).to.have.property("/api/deliveries/tracking/{trackingCode}");
        for (const name of ["Delivery", "User", "ErrorResponse", "SuccessResponse", "DeliveryTracking"]) {
            expect(spec.body.components.schemas, `schema ${name}`).to.have.property(name);
        }
    });
});
