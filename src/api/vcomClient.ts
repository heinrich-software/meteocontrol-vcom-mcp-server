import { HttpSession } from "./HttpSession";
import { SystemsClient } from "./SystemsClient";
import { MeasurementsClient } from "./MeasurementsClient";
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

  // Systems
  public getSystems;
  public getAbbreviations;
  public getSystemDetails;
  public getSystemObject;
  public getTechnicalData;
  public getLastDataInput;

  // Measurements
  public getAbbreviationMeasurements;
  public getMeasurements;
  public getBulkMeasurements;
  public getBasicsAbbreviations;
  public getBasicsAbbreviationInfo;
  public getBasicsAbbreviationMeasurements;
  public getBasicsBulkMeasurements;
  public getCalculationsAbbreviations;
  public getCalculationsAbbreviationInfo;
  public getCalculationsAbbreviationMeasurements;
  public getCalculationsBulkMeasurements;
  public getCalculationsSimulation;
  public getSatelliteIrradiance;
  public getForecastYieldSpecificEnergy;
  public getForecastForecast;

  // Tickets & Virtual Meters
  public getTickets;
  public createTicket;
  public updateTicket;
  public getVirtualMeters;
  public getVirtualMeter;
  public getVirtualMeterReadings;

  constructor(apiKey: string, config: VcomClientConfig = {}) {
    const session = new HttpSession(apiKey, config);
    this.systems = new SystemsClient(session);
    this.measurements = new MeasurementsClient(session);
    this.tickets = new TicketsClient(session);

    // Systems
    this.getSystems = this.systems.getSystems.bind(this.systems);
    this.getAbbreviations = this.systems.getAbbreviations.bind(this.systems);
    this.getSystemDetails = this.systems.getSystemDetails.bind(this.systems);
    this.getSystemObject = this.systems.getSystemObject.bind(this.systems);
    this.getTechnicalData = this.systems.getTechnicalData.bind(this.systems);
    this.getLastDataInput = this.systems.getLastDataInput.bind(this.systems);

    // Measurements
    this.getAbbreviationMeasurements = this.measurements.getAbbreviationMeasurements.bind(
      this.measurements
    );
    this.getMeasurements = this.measurements.getMeasurements.bind(this.measurements);
    this.getBulkMeasurements = this.measurements.getBulkMeasurements.bind(this.measurements);
    this.getBasicsAbbreviations = this.measurements.getBasicsAbbreviations.bind(this.measurements);
    this.getBasicsAbbreviationInfo = this.measurements.getBasicsAbbreviationInfo.bind(
      this.measurements
    );
    this.getBasicsAbbreviationMeasurements =
      this.measurements.getBasicsAbbreviationMeasurements.bind(this.measurements);
    this.getBasicsBulkMeasurements = this.measurements.getBasicsBulkMeasurements.bind(
      this.measurements
    );
    this.getCalculationsAbbreviations = this.measurements.getCalculationsAbbreviations.bind(
      this.measurements
    );
    this.getCalculationsAbbreviationInfo = this.measurements.getCalculationsAbbreviationInfo.bind(
      this.measurements
    );
    this.getCalculationsAbbreviationMeasurements =
      this.measurements.getCalculationsAbbreviationMeasurements.bind(this.measurements);
    this.getCalculationsBulkMeasurements = this.measurements.getCalculationsBulkMeasurements.bind(
      this.measurements
    );
    this.getCalculationsSimulation = this.measurements.getCalculationsSimulation.bind(
      this.measurements
    );
    this.getSatelliteIrradiance = this.measurements.getSatelliteIrradiance.bind(this.measurements);
    this.getForecastYieldSpecificEnergy = this.measurements.getForecastYieldSpecificEnergy.bind(
      this.measurements
    );
    this.getForecastForecast = this.measurements.getForecastForecast.bind(this.measurements);

    // Tickets & Virtual Meters
    this.getTickets = this.tickets.getTickets.bind(this.tickets);
    this.createTicket = this.tickets.createTicket.bind(this.tickets);
    this.updateTicket = this.tickets.updateTicket.bind(this.tickets);
    this.getVirtualMeters = this.tickets.getVirtualMeters.bind(this.tickets);
    this.getVirtualMeter = this.tickets.getVirtualMeter.bind(this.tickets);
    this.getVirtualMeterReadings = this.tickets.getVirtualMeterReadings.bind(this.tickets);
  }
}
