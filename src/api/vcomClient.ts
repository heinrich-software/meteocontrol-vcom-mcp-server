import { HttpSession } from "./HttpSession";
import { SystemsClient } from "./SystemsClient";
import { MeasurementsClient } from "./MeasurementsClient";
import { DevicesClient } from "./DevicesClient";
import { AnalyticsClient } from "./AnalyticsClient";
import { AlarmsClient } from "./AlarmsClient";
import { PortfolioClient } from "./PortfolioClient";
import { TicketsClient } from "./TicketsClient";
import { VcomClientConfig } from "./types";

export { VcomClientConfig } from "./types";

/**
 * Facade client for the MeteoControl VCOM API.
 * Composes specialized clients for better modularity and maintainability.
 */
export class VcomClient {
  private systems: SystemsClient;
  private measurements: MeasurementsClient;
  private tickets: TicketsClient;
  private devices: DevicesClient;
  private analytics: AnalyticsClient;
  private portfolio: PortfolioClient;
  private alarms: AlarmsClient;

  // Systems
  public getSystems;
  public getSystemDetails;
  public getTechnicalData;
  public getLastDataInput;

  // Measurements
  public getMeasurements;
  public getBulkMeasurements;
  public getBasicsAbbreviations;
  public getCalculationAbbreviations;
  public getSatelliteIrradiance;
  public getForecast;

  // Devices
  public getDevices;
  public getDevice;
  public getDeviceAbbreviations;
  public getDeviceMeasurements;
  public getDeviceBulkMeasurements;

  // Analytics
  public getSimulation;
  public getInverterPr;
  public getKpiTargets;
  public getEnvironmentalSavings;
  public getYieldProjection;

  // Portfolio
  public getPortfolioAbbreviations;
  public getPortfolioMeasurements;

  // Alarms
  public getAlarms;
  public getAlarm;

  // Tickets & Virtual Meters
  public getTickets;
  public createTicket;
  public updateTicket;
  public getTicket;
  public getTicketComments;
  public getTicketHistory;
  public getTicketOutage;
  public getTicketYieldLosses;
  public getTicketCauses;
  public getVirtualMeters;
  public getVirtualMeterReadings;

  constructor(apiKey: string, config: VcomClientConfig = {}) {
    const session = new HttpSession(apiKey, config);
    this.systems = new SystemsClient(session);
    this.measurements = new MeasurementsClient(session);
    this.tickets = new TicketsClient(session);
    this.devices = new DevicesClient(session);
    this.analytics = new AnalyticsClient(session);
    this.portfolio = new PortfolioClient(session);
    this.alarms = new AlarmsClient(session);

    // Systems
    this.getSystems = this.systems.getSystems.bind(this.systems);
    this.getSystemDetails = this.systems.getSystemDetails.bind(this.systems);
    this.getTechnicalData = this.systems.getTechnicalData.bind(this.systems);
    this.getLastDataInput = this.systems.getLastDataInput.bind(this.systems);

    // Measurements
    this.getMeasurements = this.measurements.getMeasurements.bind(this.measurements);
    this.getBulkMeasurements = this.measurements.getBulkMeasurements.bind(this.measurements);
    this.getBasicsAbbreviations = this.measurements.getBasicsAbbreviations.bind(this.measurements);
    this.getCalculationAbbreviations = this.measurements.getCalculationAbbreviations.bind(
      this.measurements
    );
    this.getSatelliteIrradiance = this.measurements.getSatelliteIrradiance.bind(this.measurements);
    this.getForecast = this.measurements.getForecast.bind(this.measurements);

    // Devices
    this.getDevices = this.devices.getDevices.bind(this.devices);
    this.getDevice = this.devices.getDevice.bind(this.devices);
    this.getDeviceAbbreviations = this.devices.getDeviceAbbreviations.bind(this.devices);
    this.getDeviceMeasurements = this.devices.getDeviceMeasurements.bind(this.devices);
    this.getDeviceBulkMeasurements = this.devices.getDeviceBulkMeasurements.bind(this.devices);

    // Analytics
    this.getSimulation = this.analytics.getSimulation.bind(this.analytics);
    this.getInverterPr = this.analytics.getInverterPr.bind(this.analytics);
    this.getKpiTargets = this.analytics.getKpiTargets.bind(this.analytics);
    this.getEnvironmentalSavings = this.analytics.getEnvironmentalSavings.bind(this.analytics);
    this.getYieldProjection = this.analytics.getYieldProjection.bind(this.analytics);

    // Portfolio
    this.getPortfolioAbbreviations = this.portfolio.getPortfolioAbbreviations.bind(this.portfolio);
    this.getPortfolioMeasurements = this.portfolio.getPortfolioMeasurements.bind(this.portfolio);

    // Alarms
    this.getAlarms = this.alarms.getAlarms.bind(this.alarms);
    this.getAlarm = this.alarms.getAlarm.bind(this.alarms);

    // Tickets & Virtual Meters
    this.getTickets = this.tickets.getTickets.bind(this.tickets);
    this.createTicket = this.tickets.createTicket.bind(this.tickets);
    this.updateTicket = this.tickets.updateTicket.bind(this.tickets);
    this.getTicket = this.tickets.getTicket.bind(this.tickets);
    this.getTicketComments = this.tickets.getTicketComments.bind(this.tickets);
    this.getTicketHistory = this.tickets.getTicketHistory.bind(this.tickets);
    this.getTicketOutage = this.tickets.getTicketOutage.bind(this.tickets);
    this.getTicketYieldLosses = this.tickets.getTicketYieldLosses.bind(this.tickets);
    this.getTicketCauses = this.tickets.getTicketCauses.bind(this.tickets);
    this.getVirtualMeters = this.tickets.getVirtualMeters.bind(this.tickets);
    this.getVirtualMeterReadings = this.tickets.getVirtualMeterReadings.bind(this.tickets);
  }
}
